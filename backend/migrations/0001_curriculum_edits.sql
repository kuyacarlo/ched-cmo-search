CREATE TABLE IF NOT EXISTS curriculum_edits (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS curriculum_edits_updated_at_idx
  ON curriculum_edits(updated_at DESC);
