// GET /api/recaps/:slug — public recap payload: recap + entries + stats.

import { getStore } from "./lib/db.mjs";
import { computeStats } from "./lib/stats.mjs";
import { json } from "./lib/util.mjs";

export const config = { path: "/api/recaps/:slug" };

export default async function handler(req, context) {
  const slug = context?.params?.slug;
  if (!slug) return json({ error: "Missing slug." }, 400);

  const store = await getStore();
  const found = await store.getRecapBySlug(slug);
  if (!found) return json({ error: "Recap not found." }, 404);

  const { recap, entries } = found;
  const stats = computeStats(entries);

  return json({
    slug: recap.slug,
    displayName: recap.display_name,
    themeWord: recap.theme_word,
    createdAt: recap.created_at,
    entries,
    stats,
    narrative: recap.narrative || null,
    superlatives: recap.superlatives || null,
  });
}
