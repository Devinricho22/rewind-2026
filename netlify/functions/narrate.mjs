// POST /api/narrate — generate (once) and cache a recap's narrative +
// superlatives. Body: { slug, editToken }.
//
// Generation path:
//   1. Netlify AI Gateway via the OpenAI SDK. `new OpenAI()` takes no
//      arguments — on Netlify the gateway injects the base URL + credentials
//      through the environment at runtime. Model: env AI_MODEL, default
//      "gpt-4o-mini" (gpt-5-mini is not in the gateway's direct catalog —
//      it fell back to OpenRouter, whose provider privacy settings reject
//      every provider). The prompt asks for strict JSON.
//   2. On ANY failure (no gateway, bad response, timeout…) we fall back to a
//      deterministic local template generator. This endpoint must never 500
//      just because the AI is down.
//
// The result is cached into the database (generate once per recap).

import { timingSafeEqual } from "node:crypto";
import { getStore } from "./lib/db.mjs";
import { computeStats, MONTH_NAMES } from "./lib/stats.mjs";
import { generateLocalNarrative } from "./lib/narrate-local.mjs";
import { hashToken, json } from "./lib/util.mjs";

export const config = { path: "/api/narrate", method: "POST" };

function tokenMatches(provided, storedHash) {
  if (!provided || !storedHash) return false;
  const a = Buffer.from(hashToken(provided), "hex");
  const b = Buffer.from(String(storedHash), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

async function callModel(client, model, prompt) {
  const completion = await client.chat.completions.create({
    model,
    messages: [
      { role: "system", content: "You write delightful year-in-review recaps. You always answer with valid JSON only." },
      { role: "user", content: prompt },
    ],
    response_format: { type: "json_object" },
  });
  return completion?.choices?.[0]?.message?.content;
}

async function tryAiGateway(recap, entries, stats) {
  const { default: OpenAI } = await import("openai");
  const model = process.env.AI_MODEL || "gpt-4o-mini";

  const entryLines = entries
    .map((e) => `- ${MONTH_NAMES[e.month - 1]} [${e.category}]: ${e.text}`)
    .join("\n");

  const prompt = [
    `You are writing a warm, personal "2026 year in review" for ${recap.display_name}.`,
    recap.theme_word ? `Their one-word theme for the year: "${recap.theme_word}".` : "",
    `Stats: ${stats.totalMoments} highlights across ${stats.monthsActive} months; busiest month ${stats.busiestMonthName}; dominant category ${stats.dominantCategory}; longest monthly streak ${stats.longestStreak}.`,
    `Their highlights:\n${entryLines}`,
    "",
    `Reply with ONLY a JSON object of the shape:`,
    `{"narrative": "<3 short paragraphs separated by \\n\\n, warm and specific, referencing their real moments>", "superlatives": [{"title": "<short award title>", "detail": "<one or two sentences>"}]}`,
    `Give 3 or 4 superlatives (e.g. "The Plot-Twist Month", "Main Character Energy", "The Unbroken Streak", "Most Quotable Moment"). No markdown, no extra keys.`,
  ]
    .filter(Boolean)
    .join("\n");

  // Path 1: provider SDK env vars injected by the gateway (OPENAI_API_KEY /
  // OPENAI_BASE_URL). Path 2: the always-injected gateway pair passed
  // explicitly. Either may be the live route depending on team setup.
  let raw;
  const errors = [];
  try {
    raw = await callModel(new OpenAI(), model, prompt);
  } catch (err) {
    errors.push(`sdk: ${err?.message || err}`);
  }
  if (!raw && process.env.NETLIFY_AI_GATEWAY_BASE_URL && process.env.NETLIFY_AI_GATEWAY_KEY) {
    try {
      const client = new OpenAI({
        apiKey: process.env.NETLIFY_AI_GATEWAY_KEY,
        baseURL: process.env.NETLIFY_AI_GATEWAY_BASE_URL,
      });
      raw = await callModel(client, model, prompt);
    } catch (err) {
      errors.push(`gateway-pair: ${err?.message || err}`);
    }
  }
  if (!raw) throw new Error(errors.join(" | ") || "Empty AI response");
  const parsed = JSON.parse(raw);
  if (
    typeof parsed.narrative !== "string" ||
    !parsed.narrative.trim() ||
    !Array.isArray(parsed.superlatives) ||
    parsed.superlatives.length === 0
  ) {
    throw new Error("AI response failed shape validation");
  }
  const superlatives = parsed.superlatives
    .filter((s) => s && typeof s.title === "string" && typeof s.detail === "string")
    .slice(0, 4)
    .map((s) => ({ title: s.title.trim(), detail: s.detail.trim() }));
  if (superlatives.length === 0) throw new Error("AI returned no usable superlatives");
  return { narrative: parsed.narrative.trim(), superlatives };
}

export default async function handler(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Request body must be JSON." }, 400);
  }

  const slug = String(body.slug || "").trim();
  const editToken = String(body.editToken || "");
  if (!slug) return json({ error: "slug is required." }, 400);

  const store = await getStore();
  const found = await store.getRecapBySlug(slug);
  if (!found) return json({ error: "Recap not found." }, 404);
  const { recap, entries } = found;

  if (!tokenMatches(editToken, recap.edit_token_hash)) {
    return json({ error: "Invalid edit token." }, 403);
  }

  // Already generated? Serve the cache — generation happens once per recap.
  if (recap.narrative && Array.isArray(recap.superlatives) && recap.superlatives.length) {
    return json({
      narrative: recap.narrative,
      superlatives: recap.superlatives,
      source: "cache",
    });
  }

  const stats = computeStats(entries);

  let result;
  let source;
  let aiError;
  try {
    result = await tryAiGateway(recap, entries, stats);
    source = "ai";
  } catch (err) {
    aiError = String(err?.message || err);
    console.error("narrate: AI gateway failed:", aiError);
    result = generateLocalNarrative(recap, entries, stats);
    source = "template";
  }

  // Cache only AI results. A template fallback is served for this request
  // but not persisted, so a later narrate can retry the gateway instead of
  // locking the recap into a fallback narrative forever.
  if (source === "ai") {
    await store.saveNarrative(slug, result.narrative, result.superlatives);
  }
  const payload = { narrative: result.narrative, superlatives: result.superlatives, source };
  if (body.debug === true && aiError) payload.aiError = aiError;
  return json(payload);
}
