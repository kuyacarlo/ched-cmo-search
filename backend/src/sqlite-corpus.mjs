// Node.js SQLite storage adapter for the CHED CMO corpus (local dev/tests and
// the standalone Node HTTP server). The Cloudflare Worker uses d1-corpus.mjs.
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { notFound } from './errors.mjs';
import {
  DOCUMENT_SQL,
  META_SQL,
  executeList,
  executeSearch,
  infoFromMetaRows,
} from './cmo.mjs';

export function openCorpus(dbPath) {
  if (!existsSync(dbPath)) {
    throw new Error(`CMO SQLite index not found at ${dbPath}. Run \`pnpm api:index\` first.`);
  }

  const db = new DatabaseSync(dbPath, { readOnly: true });
  const statements = new Map();

  function statement(sql) {
    let stmt = statements.get(sql);
    if (!stmt) {
      stmt = db.prepare(sql);
      statements.set(sql, stmt);
    }
    return stmt;
  }

  function all(sql, params) {
    return statement(sql).all(...params);
  }

  function get(sql, params) {
    return statement(sql).get(...params);
  }

  const info = infoFromMetaRows(all(META_SQL, []));

  return {
    info,
    search: (params) => executeSearch(all, params),
    list: (params) => executeList(all, params),
    getDocument: (id) => {
      const row = get(DOCUMENT_SQL, [id]);
      if (!row) throw notFound('Document not found.');
      return row;
    },
    close: () => db.close(),
  };
}
