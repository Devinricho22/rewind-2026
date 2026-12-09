-- REWIND — initial schema
-- recaps: one row per published year-in-review page.
-- entries: the monthly highlight moments belonging to a recap.

CREATE TABLE IF NOT EXISTS recaps (
  id               serial PRIMARY KEY,
  slug             text UNIQUE NOT NULL,
  display_name     text NOT NULL,
  theme_word       text NOT NULL DEFAULT '',
  edit_token_hash  text NOT NULL,
  narrative        text,
  superlatives     jsonb,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS entries (
  id        serial PRIMARY KEY,
  recap_id  integer NOT NULL REFERENCES recaps (id) ON DELETE CASCADE,
  month     integer NOT NULL CHECK (month BETWEEN 1 AND 12),
  category  text NOT NULL,
  text      text NOT NULL
);

CREATE INDEX IF NOT EXISTS entries_recap_id_idx ON entries (recap_id);
CREATE INDEX IF NOT EXISTS recaps_slug_idx ON recaps (slug);
