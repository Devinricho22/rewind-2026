// POST /api/recaps — create a recap + its entries.
// Returns { slug, url, editToken }. The edit token is shown once; only its
// SHA-256 hash is stored.

import { getStore } from "./lib/db.mjs";
import { CATEGORIES } from "./lib/stats.mjs";
import { hashToken, json, newEditToken, slugify, slugSuffix } from "./lib/util.mjs";

export const config = { path: "/api/recaps", method: "POST" };

function badRequest(message) {
  return json({ error: message }, 400);
}

export default async function handler(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return badRequest("Request body must be JSON.");
  }

  const displayName = String(body.displayName || "").trim();
  const themeWord = String(body.themeWord || "").trim();
  const entries = Array.isArray(body.entries) ? body.entries : [];

  if (!displayName) return badRequest("displayName is required.");
  if (displayName.length > 80) return badRequest("displayName is too long (max 80).");
  if (themeWord.length > 40) return badRequest("themeWord is too long (max 40).");
  if (entries.length < 1 || entries.length > 12)
    return badRequest("Provide between 1 and 12 highlight entries.");

  const cleanEntries = [];
  for (const [i, e] of entries.entries()) {
    const month = Number(e?.month);
    const category = String(e?.category || "").trim().toLowerCase();
    const text = String(e?.text || "").trim();
    if (!Number.isInteger(month) || month < 1 || month > 12)
      return badRequest(`Entry ${i + 1}: month must be 1–12.`);
    if (!CATEGORIES.includes(category))
      return badRequest(`Entry ${i + 1}: category must be one of ${CATEGORIES.join(", ")}.`);
    if (!text) return badRequest(`Entry ${i + 1}: text is required.`);
    if (text.length > 280) return badRequest(`Entry ${i + 1}: text is too long (max 280).`);
    cleanEntries.push({ month, category, text });
  }

  const store = await getStore();

  let slug = null;
  for (let attempt = 0; attempt < 6 && !slug; attempt++) {
    const candidate = `${slugify(displayName)}-2026-${slugSuffix()}`;
    if (!(await store.slugExists(candidate))) slug = candidate;
  }
  if (!slug) return json({ error: "Could not allocate a unique slug, please retry." }, 503);

  const editToken = newEditToken();
  const recap = await store.createRecap({
    slug,
    displayName,
    themeWord,
    editTokenHash: hashToken(editToken),
    entries: cleanEntries,
  });

  return json(
    { slug: recap.slug, url: `/r/${recap.slug}`, editToken },
    201,
  );
}
