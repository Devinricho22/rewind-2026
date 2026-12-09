// Storage layer for REWIND.
//
// Production: Netlify Database via getDatabase() from "@netlify/database"
// (credentials are injected by the Netlify platform at runtime; the schema
// lives in netlify/database/migrations/).
//
// Local fallback: if the Netlify Database is unavailable (no platform env,
// e.g. running the smoke test with plain `node`), we transparently fall back
// to an in-memory store so the function logic can be exercised end to end.
// The fallback is ONLY a local-testing convenience — on Netlify the real
// database is always used.

let sqlDbPromise = null;
let mode = null; // "sql" | "memory"

async function initSqlDb() {
  try {
    const mod = await import("@netlify/database");
    const db = mod.getDatabase();
    // Probe: getDatabase() can return a handle lazily, so run a trivial
    // query to be sure the database is actually reachable.
    await db.sql`SELECT 1 AS ok`;
    mode = "sql";
    return db;
  } catch {
    mode = "memory";
    return null;
  }
}

async function getSqlDb() {
  if (!sqlDbPromise) sqlDbPromise = initSqlDb();
  return sqlDbPromise;
}

export async function storageMode() {
  await getSqlDb();
  return mode;
}

// ---------------------------------------------------------------------------
// In-memory fallback store
// ---------------------------------------------------------------------------
const mem = {
  nextRecapId: 1,
  nextEntryId: 1,
  recaps: new Map(), // slug -> recap row
  entries: [], // entry rows
};

const memStore = {
  async slugExists(slug) {
    return mem.recaps.has(slug);
  },
  async createRecap({ slug, displayName, themeWord, editTokenHash, entries }) {
    const recap = {
      id: mem.nextRecapId++,
      slug,
      display_name: displayName,
      theme_word: themeWord,
      edit_token_hash: editTokenHash,
      narrative: null,
      superlatives: null,
      created_at: new Date().toISOString(),
    };
    mem.recaps.set(slug, recap);
    for (const e of entries) {
      mem.entries.push({
        id: mem.nextEntryId++,
        recap_id: recap.id,
        month: e.month,
        category: e.category,
        text: e.text,
      });
    }
    return recap;
  },
  async getRecapBySlug(slug) {
    const recap = mem.recaps.get(slug);
    if (!recap) return null;
    const entries = mem.entries
      .filter((e) => e.recap_id === recap.id)
      .sort((a, b) => a.month - b.month || a.id - b.id)
      .map(({ month, category, text }) => ({ month, category, text }));
    return { recap, entries };
  },
  async saveNarrative(slug, narrative, superlatives) {
    const recap = mem.recaps.get(slug);
    if (!recap) return false;
    recap.narrative = narrative;
    recap.superlatives = superlatives;
    return true;
  },
};

// ---------------------------------------------------------------------------
// Netlify Database (SQL) store
// ---------------------------------------------------------------------------
function makeSqlStore(db) {
  const { sql } = db;
  return {
    async slugExists(slug) {
      const rows = await sql`SELECT id FROM recaps WHERE slug = ${slug} LIMIT 1`;
      return rows.length > 0;
    },
    async createRecap({ slug, displayName, themeWord, editTokenHash, entries }) {
      const rows = await sql`
        INSERT INTO recaps (slug, display_name, theme_word, edit_token_hash)
        VALUES (${slug}, ${displayName}, ${themeWord}, ${editTokenHash})
        RETURNING id, slug, display_name, theme_word, edit_token_hash, narrative, superlatives, created_at
      `;
      const recap = rows[0];
      for (const e of entries) {
        await sql`
          INSERT INTO entries (recap_id, month, category, text)
          VALUES (${recap.id}, ${e.month}, ${e.category}, ${e.text})
        `;
      }
      return recap;
    },
    async getRecapBySlug(slug) {
      const rows = await sql`SELECT * FROM recaps WHERE slug = ${slug} LIMIT 1`;
      if (rows.length === 0) return null;
      const recap = rows[0];
      const entryRows = await sql`
        SELECT month, category, text FROM entries
        WHERE recap_id = ${recap.id}
        ORDER BY month ASC, id ASC
      `;
      return { recap, entries: entryRows };
    },
    async saveNarrative(slug, narrative, superlatives) {
      const rows = await sql`
        UPDATE recaps
        SET narrative = ${narrative}, superlatives = ${JSON.stringify(superlatives)}::jsonb
        WHERE slug = ${slug}
        RETURNING id
      `;
      return rows.length > 0;
    },
  };
}

let storePromise = null;
export function getStore() {
  if (!storePromise) {
    storePromise = (async () => {
      const db = await getSqlDb();
      return db ? makeSqlStore(db) : memStore;
    })();
  }
  return storePromise;
}
