CREATE TABLE IF NOT EXISTS document_edits (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS document_edits_updated_at_idx
  ON document_edits(updated_at DESC);
