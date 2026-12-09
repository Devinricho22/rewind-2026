# REWIND — Your 2026 in Review

A personal **year-in-review generator** built for the Netlify Unwrapped
hackathon (Track 2 — "year in review"). You drop in your monthly highlights,
and REWIND turns them into a beautiful, shareable story page: story-card
sections with your stats, an AI-written narrative, superlatives
("The Plot-Twist Month", "Main Character Energy"…), a month-by-month
timeline, confetti, and a downloadable PNG share card.

**Live flow:** create on the landing page → get a public link like
`/r/devin-2026-a1b2c3` → anyone can view the story, no login needed.

**Live site:** https://rewind-2026-wpf1.netlify.app/
**Sample recap (AI-narrated):** https://rewind-2026-wpf1.netlify.app/r/devin-2026-8607e6

## How Netlify primitives are the core of this app

### Netlify Database (core #1 — persistence)
Every recap and every highlight lives in **Netlify Database** (Postgres,
auto-provisioned). Schema in `netlify/database/migrations/`:

- `recaps` — slug (public id), display name, theme word, SHA-256 hash of the
  owner's edit token, and the **cached narrative + superlatives (jsonb)**.
- `entries` — one row per highlight: recap, month (1–12), category, text.

The public page `/r/:slug` is rendered entirely from database reads through
the `GET /api/recaps/:slug` function, and server-side stats (busiest month,
dominant category, longest active streak, total moments) are computed from
those rows on every request.

### Netlify AI Gateway (core #2 — the story)
`POST /api/narrate` calls an LLM **through the Netlify AI Gateway** using the
OpenAI SDK with zero configuration — `new OpenAI()` with no arguments; the
gateway injects the endpoint and credentials at runtime. The model is chosen
with the `AI_MODEL` env var (default `gpt-4o-mini`). The prompt returns strict
JSON (`{ narrative, superlatives[] }`), which is **cached back into Netlify
Database** — generation happens exactly once per recap, so AI credits are
spent once, not per page view.

If the AI call fails for any reason, the function falls back to a
deterministic local template generator (warm narrative + superlatives built
from the recap's own stats and entries) — a REWIND page never ships without
its story.

### Netlify Functions + static hosting
- `POST /api/recaps` — create a recap + entries, returns the slug and a
  one-time edit token (only its hash is stored; the token unlocks narration).
- `GET /api/recaps/:slug` — public payload: recap + entries + computed stats.
- `POST /api/narrate` — generate + cache the narrative (edit-token gated).
- Static frontend in `public/` (vanilla HTML/CSS/JS, no framework): landing +
  create form, and the scroll-snap story deck at `/r/:slug`
  (rewritten to `recap.html` via `netlify.toml`).

## Run it locally

```bash
npm install
npm test          # smoke test: exercises the functions against an
                  # in-memory fallback store (no Netlify account needed)
```

For full local dev with real Functions + Database, use the Netlify CLI:

```bash
npm i -g netlify-cli
netlify dev       # serves public/ + functions; provisions a dev database
```

## Deploy

1. Push this repo to GitHub and import it in Netlify (or `netlify link` +
   `netlify deploy --prod`).
2. On the first production deploy, Netlify provisions the database and runs
   the migrations in `netlify/database/migrations/` automatically, and the
   AI Gateway becomes available to the functions — no keys to configure.
3. (Optional) Set `AI_MODEL` in the Netlify UI to pick a different gateway
   model.

Free plan is enough — the app uses no paid services.
