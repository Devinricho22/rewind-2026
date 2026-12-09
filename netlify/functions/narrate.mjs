// POST /api/narrate — generate (once) and cache a recap's narrative +
// superlatives. Body: { slug, editToken }.
//
// Generation path:
//   1. Netlify AI Gateway via the OpenAI SDK. `new OpenAI()` takes no
//      arguments — on Netlify the gateway injects the base URL + credentials
//      through the environment at runtime. Model: env AI_MODEL, default
//      "gpt-5-mini". The prompt asks for strict JSON.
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

async function tryAiGateway(recap, entries, stats) {
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI(); // Netlify AI Gateway injects credentials.
  const model = process.env.AI_MODEL || "gpt-5-mini";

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

  const completion = await client.chat.completions.create({
    model,
    messages: [
      { role: "system", content: "You write delightful year-in-review recaps. You always answer with valid JSON only." },
      { role: "user", content: prompt },
    ],
    response_format: { type: "json_object" },
  });

  const raw = completion?.choices?.[0]?.message?.content;
  if (!raw) throw new Error("Empty AI response");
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
  try {
    result = await tryAiGateway(recap, entries, stats);
    source = "ai";
  } catch {
    result = generateLocalNarrative(recap, entries, stats);
    source = "template";
  }

  await store.saveNarrative(slug, result.narrative, result.superlatives);
  return json({ narrative: result.narrative, superlatives: result.superlatives, source });
}
