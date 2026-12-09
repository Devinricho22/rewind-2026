// Smoke test: exercise the Netlify Function handlers directly with mock
// Request objects. Locally there is no Netlify Database, so lib/db.mjs falls
// back to its in-memory store, and /api/narrate must fall back to the local
// template generator (source: "template"). Run: npm test

import assert from "node:assert/strict";

import createRecap from "../netlify/functions/create-recap.mjs";
import getRecap from "../netlify/functions/get-recap.mjs";
import narrate from "../netlify/functions/narrate.mjs";
import { storageMode } from "../netlify/functions/lib/db.mjs";

function post(path, body) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
function get(path) {
  return new Request(`http://localhost${path}`, { method: "GET" });
}

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`  ✓ ${name}`);
  } catch (err) {
    results.push(`  ✗ ${name}\n    ${err.message}`);
    process.exitCode = 1;
  }
}

// --- Sample year: streak Jan–Mar, busiest = March (2), dominant = work (3) ---
const payload = {
  displayName: "Devin",
  themeWord: "Becoming",
  entries: [
    { month: 1, category: "work", text: "Started a brand-new role and shipped my first project." },
    { month: 2, category: "work", text: "Got promoted to lead on the platform team." },
    { month: 3, category: "work", text: "Launched the big rewrite everyone said would slip." },
    { month: 3, category: "fun", text: "Road trip along the coast with old friends." },
    { month: 5, category: "health", text: "Ran my first 10K without stopping." },
    { month: 8, category: "learning", text: "Finished a ceramics course and made a very lopsided vase." },
  ],
};

console.log("REWIND smoke test");
console.log(`storage mode: ${await storageMode()} (memory expected locally)`);

// 1) CREATE
const createRes = await createRecap(post("/api/recaps", payload));
const created = await createRes.json();
check("create returns 201", () => assert.equal(createRes.status, 201));
check("create returns a slug", () => assert.match(created.slug, /^devin-2026-[0-9a-f]{6}$/));
check("create returns an edit token", () => assert.ok(created.editToken?.length >= 32));
check("create returns the public url", () => assert.equal(created.url, `/r/${created.slug}`));

// 2) GET + stats
const getRes = await getRecap(get(`/api/recaps/${created.slug}`), { params: { slug: created.slug } });
const recap = await getRes.json();
check("get returns 200", () => assert.equal(getRes.status, 200));
check("get returns all 6 entries", () => assert.equal(recap.entries.length, 6));
check("stats.totalMoments = 6", () => assert.equal(recap.stats.totalMoments, 6));
check("stats.busiestMonth = 3 (March, 2 entries)", () => assert.equal(recap.stats.busiestMonth, 3));
check("stats.dominantCategory = work (3 entries)", () => assert.equal(recap.stats.dominantCategory, "work"));
check("stats.longestStreak = 3 (Jan–Mar)", () => assert.equal(recap.stats.longestStreak, 3));
check("no narrative before narrate", () => assert.equal(recap.narrative, null));
check("edit token hash is never exposed", () => assert.ok(!("edit_token_hash" in recap) && !("editTokenHash" in recap)));

// 3) NARRATE with a wrong token -> 403
const badRes = await narrate(post("/api/narrate", { slug: created.slug, editToken: "wrong-token" }));
check("narrate rejects a bad edit token (403)", () => assert.equal(badRes.status, 403));

// 4) NARRATE with the right token -> template fallback locally
const narrateRes = await narrate(post("/api/narrate", { slug: created.slug, editToken: created.editToken }));
const story = await narrateRes.json();
check("narrate returns 200", () => assert.equal(narrateRes.status, 200));
check("narrative is non-empty", () => assert.ok(typeof story.narrative === "string" && story.narrative.length > 80));
check("narrative mentions the theme word", () => assert.ok(story.narrative.includes("Becoming")));
check("3–4 superlatives returned", () => assert.ok(Array.isArray(story.superlatives) && story.superlatives.length >= 3 && story.superlatives.length <= 4));
check("superlatives have title + detail", () => story.superlatives.forEach((s) => { assert.ok(s.title && s.detail); }));
check("source is 'template' locally (no AI Gateway)", () => assert.equal(story.source, "template"));

// 5) GET again -> narrative is cached in the store
const get2Res = await getRecap(get(`/api/recaps/${created.slug}`), { params: { slug: created.slug } });
const recap2 = await get2Res.json();
check("cached narrative present on second get", () => assert.equal(recap2.narrative, story.narrative));
check("cached superlatives present on second get", () => assert.deepEqual(recap2.superlatives, story.superlatives));

// 6) NARRATE again -> served from cache, not regenerated
const narrate2Res = await narrate(post("/api/narrate", { slug: created.slug, editToken: created.editToken }));
const story2 = await narrate2Res.json();
check("second narrate served from cache", () => assert.equal(story2.source, "cache"));

// 7) Unknown slug -> 404
const nfRes = await getRecap(get("/api/recaps/nope-2026-zzzzzz"), { params: { slug: "nope-2026-zzzzzz" } });
check("unknown slug returns 404", () => assert.equal(nfRes.status, 404));

console.log(results.join("\n"));
if (process.exitCode) {
  console.error("\nSMOKE TEST FAILED");
} else {
  console.log("\nSMOKE TEST PASSED — all checks green.");
  console.log("\nSample narrative (template fallback):\n");
  console.log(story.narrative);
  console.log("\nSuperlatives:");
  story.superlatives.forEach((s) => console.log(`  ${s.title} — ${s.detail}`));
}
