// Cloudflare D1 storage adapter for the CHED CMO corpus.
import { notFound } from './errors.mjs';
import {
  DOCUMENT_SQL,
  META_SQL,
  executeList,
  executeSearch,
  infoFromMetaRows,
} from './cmo.mjs';

export async function loadD1CorpusInfo(db) {
  const result = await db.prepare(META_SQL).all();
  if (result.success === false) throw new Error('D1 query failed while loading meta.');
  return infoFromMetaRows(result.results || []);
}

export function createD1Corpus(db, info) {
  async function all(sql, params) {
    const result = await db.prepare(sql).bind(...params).all();
    if (result.success === false) throw new Error('D1 query failed.');
    return result.results || [];
  }

  async function first(sql, params) {
    const row = await db.prepare(sql).bind(...params).first();
    return row ?? null;
  }

  return {
    info,
    search: (params) => executeSearch(all, params),
    list: (params) => executeList(all, params),
    getDocument: async (id) => {
      const row = await first(DOCUMENT_SQL, [id]);
      if (!row) throw notFound('Document not found.');
      return row;
    },
    close: () => {},
  };
}
