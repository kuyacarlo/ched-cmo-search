// Cloudflare Worker entry point: serves the CMO + BetterGov ODP API on
// /api/* from D1, and mirrored CMO PDFs on /cmo/* from R2; static assets
// (dist/) are served by Workers Static Assets for every other path
// (see wrangler.jsonc).
import odpSchema from './odp-openapi.json' with { type: 'json' };
import { memoNumber, memoPath, memoSlugKey } from '../src/catalog.js';
import { createApiApp } from './src/app.mjs';
import { createD1Corpus, loadD1CorpusInfo } from './src/d1-corpus.mjs';
import { createOdpClient } from './src/odp.mjs';
import { createCurriculumEditsStore } from './src/curriculum-edits.mjs';
import { createDocumentEditsStore } from './src/document-edits.mjs';

const INFO_TTL_MS = 60_000;
let infoPromise = null;
let infoLoadedAt = 0;
let odpClient = null;

function getOdpClient(env) {
  if (!odpClient) {
    odpClient = createOdpClient({
      schema: odpSchema,
      origin: env.ODP_UPSTREAM_ORIGIN || 'https://data.bettergov.ph',
      cacheTtlMs: 300_000,
      cacheMaxEntries: 200,
      timeoutMs: 15_000,
    });
  }
  return odpClient;
}

function getInfo(db) {
  const now = Date.now();
  if (!infoPromise || now - infoLoadedAt >= INFO_TTL_MS) {
    infoLoadedAt = now;
    infoPromise = loadD1CorpusInfo(db).catch((err) => {
      infoPromise = null;
      infoLoadedAt = 0;
      throw err;
    });
  }
  return infoPromise;
}

function plainText(status, message, extraHeaders = {}) {
  return new Response(message, {
    status,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function safeInlineDisposition(filename) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

// Route: /cmo/<year>/<percent-encoded-filename>.pdf -> R2 key
// pdfs/<year>/<filename>.pdf. Returns null for paths outside /cmo/.
function parsePdfRoute(pathname) {
  if (pathname !== '/cmo' && !pathname.startsWith('/cmo/')) return null;
  const parts = pathname.slice('/cmo/'.length).split('/');
  if (parts.length === 1 && parts[0]) {
    let id;
    try {
      id = decodeURIComponent(parts[0]);
    } catch {
      return { error: 400, message: 'Invalid CMO path.' };
    }
    if (!id || id === '.' || id === '..' || id.includes('/') || id.includes('\\') || id.includes('\0')) {
      return { error: 400, message: 'Invalid CMO path.' };
    }
    if (!id.toLowerCase().endsWith('.pdf')) {
      return { legacyId: id };
    }
  }
  if (parts.length !== 2) return { error: 404, message: 'PDF not found.' };

  let year;
  let filename;
  try {
    year = decodeURIComponent(parts[0]);
    filename = decodeURIComponent(parts[1]);
  } catch {
    return { error: 400, message: 'Invalid PDF path.' };
  }

  if (!/^\d{4}$/.test(year) || Number(year) < 1900 || Number(year) > 2100) {
    return { error: 400, message: 'Invalid CMO year.' };
  }
  if (
    filename === '' ||
    filename === '.' ||
    filename === '..' ||
    filename.includes('/') ||
    filename.includes('\\') ||
    filename.includes('\0') ||
    !filename.toLowerCase().endsWith('.pdf')
  ) {
    return { error: 400, message: 'Invalid PDF filename.' };
  }

  return { year, filename, key: `pdfs/${year}/${filename}` };
}

async function legacyMemoRedirect(legacyId, env, url) {
  const fallback = new URL('/', url).toString();
  if (!env?.DB || typeof env.DB.prepare !== 'function') {
    return Response.redirect(fallback, 302);
  }
  try {
    const row = await env.DB.prepare(
      'SELECT id, year, cmo_no, cmo_reference FROM documents WHERE id = ?',
    )
      .bind(legacyId)
      .first();
    if (row) return Response.redirect(new URL(memoPath(row), url).toString(), 302);
  } catch (err) {
    console.error(`[pdf] legacy id lookup failed for ${legacyId}: ${err?.message || err}`);
  }
  return Response.redirect(fallback, 302);
}

async function serveCmoPdf(request, env, url) {
  const route = parsePdfRoute(url.pathname);
  if (!route) return null;
  const method = request.method || 'GET';
  if (route.legacyId) {
    if (method !== 'GET' && method !== 'HEAD') {
      return plainText(405, 'Method not allowed.\n', {
        allow: 'GET, HEAD, OPTIONS',
        'access-control-allow-origin': '*',
      });
    }
    return legacyMemoRedirect(route.legacyId, env, url);
  }
  if (route.error) return plainText(route.error, route.message);
  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        allow: 'GET, HEAD, OPTIONS',
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, HEAD, OPTIONS',
        'access-control-allow-headers': 'Range, If-None-Match, If-Range',
        'access-control-max-age': '86400',
        'cache-control': 'no-store',
        'content-length': '0',
      },
    });
  }
  if (method !== 'GET' && method !== 'HEAD') {
    return plainText(405, 'Method not allowed.\n', {
      allow: 'GET, HEAD, OPTIONS',
      'access-control-allow-origin': '*',
    });
  }

  if (!env.PDFS || typeof env.PDFS.get !== 'function') {
    return plainText(503, 'PDF storage is not configured.\n');
  }

  let object;
  let totalSize;
  try {
    if (method === 'HEAD') {
      object = await env.PDFS.head(route.key);
      if (!object) return plainText(404, 'PDF not found.\n');
      totalSize = object.size;
    } else {
      try {
        // Passing the request headers lets R2 parse Range / If-Range.
        object = await env.PDFS.get(route.key, { range: request.headers });
      } catch (err) {
        if (String(err?.message || err).includes('(10039)')) {
          const head = await env.PDFS.head(route.key);
          if (!head) return plainText(404, 'PDF not found.\n');
          return plainText(416, 'Range not satisfiable.\n', {
            'content-range': `bytes */${head.size}`,
          });
        }
        throw err;
      }
      if (!object) return plainText(404, 'PDF not found.\n');
      totalSize = object.size;
    }
  } catch (err) {
    console.error(`[pdf] R2 read failed for ${route.key}: ${err?.message || err}`);
    return plainText(502, 'PDF storage unavailable.\n');
  }

  const headers = new Headers();
  if (typeof object.writeHttpMetadata === 'function') object.writeHttpMetadata(headers);
  headers.set('content-type', 'application/pdf');
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  headers.set('accept-ranges', 'bytes');
  headers.set('x-content-type-options', 'nosniff');
  headers.set('content-disposition', safeInlineDisposition(route.filename));
  if (object.httpEtag) headers.set('etag', object.httpEtag);
  if (object.uploaded instanceof Date) headers.set('last-modified', object.uploaded.toUTCString());

  const ifNoneMatch = request.headers.get('if-none-match');
  if (
    object.httpEtag &&
    ifNoneMatch &&
    (ifNoneMatch.trim() === '*' || ifNoneMatch.split(',').some((tag) => tag.trim() === object.httpEtag))
  ) {
    headers.delete('content-length');
    return new Response(null, { status: 304, headers });
  }

  if (method === 'HEAD') {
    headers.set('content-length', String(totalSize));
    return new Response(null, { status: 200, headers });
  }

  const range = object.range;
  const isPartial =
    range &&
    typeof range === 'object' &&
    'offset' in range &&
    typeof range.offset === 'number' &&
    typeof range.length === 'number' &&
    range.length > 0 &&
    range.length < totalSize;
  if (isPartial) {
    const end = range.offset + range.length - 1;
    headers.set('content-range', `bytes ${range.offset}-${end}/${totalSize}`);
    headers.set('content-length', String(range.length));
    return new Response(object.body, { status: 206, headers });
  }

  headers.set('content-length', String(totalSize));
  return new Response(object.body, { status: 200, headers });
}

function cmoCacheTtl(pathname) {
  if (pathname === '/api/v1') return 60;
  if (pathname === '/api/v1/search' || pathname === '/api/v1/documents') return 300;
  return 0;
}

const RAW_MEMO_RE = /^\/(\d{4})\/(\d{1,4}[A-Za-z]?)\.(pdf|md)$/i;

function pdfFilenameFromUrl(sourceUrl) {
  try {
    const pathname = new URL(sourceUrl).pathname;
    const raw = pathname.slice(pathname.lastIndexOf('/') + 1);
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

async function serveRawMemo(request, env, url) {
  const match = RAW_MEMO_RE.exec(url.pathname);
  if (!match) return null;
  const method = request.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    return plainText(405, 'Method not allowed.\n', { allow: 'GET, HEAD, OPTIONS' });
  }
  if (!env?.DB || typeof env.DB.prepare !== 'function') {
    return plainText(503, 'Database is not configured.\n');
  }
  const [, year, slug, ext] = match;
  const targetKey = memoSlugKey(slug);
  const { results } = await env.DB.prepare(
    'SELECT id, year, cmo_no, cmo_reference, source_url, markdown FROM documents WHERE year = ?',
  )
    .bind(Number(year))
    .all();
  const row = (results || []).find((r) => memoSlugKey(memoNumber(r)) === targetKey);
  if (!row) return plainText(404, 'Memorandum order not found.\n');

  if (ext.toLowerCase() === 'md') {
    const body = row.markdown || '';
    return new Response(method === 'HEAD' ? null : body, {
      status: 200,
      headers: {
        'content-type': 'text/markdown; charset=utf-8',
        'cache-control': 'public, max-age=300',
        'x-content-type-options': 'nosniff',
      },
    });
  }

  const filename = pdfFilenameFromUrl(row.source_url);
  if (!filename) return plainText(404, 'PDF not found.\n');
  const pdfUrl = new URL(`/cmo/${year}/${encodeURIComponent(filename)}`, url);
  return serveCmoPdf(new Request(pdfUrl, { method, headers: request.headers }), env, pdfUrl);
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);

      // Handle raw /<year>/<slug>.pdf and /<year>/<slug>.md routes.
      const rawMemoResponse = await serveRawMemo(request, env, url);
      if (rawMemoResponse) return rawMemoResponse;

      // Handle mirrored PDFs before touching D1.
      const pdfResponse = await serveCmoPdf(request, env, url);
      if (pdfResponse) return pdfResponse;

      const method = request.method || 'GET';
      const normalizedPath =
        url.pathname.length > 1 && url.pathname.endsWith('/')
          ? url.pathname.replace(/\/+$/, '')
          : url.pathname;
      const cmoTtl = method === 'GET' ? cmoCacheTtl(normalizedPath) : 0;
      let cmoCacheKey = null;
      let cmoCache = null;
      if (cmoTtl > 0 && typeof caches !== 'undefined') {
        try {
          cmoCache = caches.default;
          cmoCacheKey = new Request(url.toString(), { method: 'GET' });
          const hit = await cmoCache.match(cmoCacheKey);
          if (hit) {
            const headers = new Headers(hit.headers);
            headers.set('x-cache', 'HIT');
            return new Response(hit.body, { status: hit.status, headers });
          }
        } catch (err) {
          cmoCache = null;
          cmoCacheKey = null;
          console.error(`[worker] edge cache unavailable: ${err?.message || err}`);
        }
      }

      const info = await getInfo(env.DB);
      const corpus = createD1Corpus(env.DB, info);
      const app = createApiApp({
        corpus,
        odp: getOdpClient(env),
        curriculumEdits: {
          store: createCurriculumEditsStore(env.DB),
          password: env.CURRICULUM_EDIT_PASSWORD || '',
        },
        documentEdits: {
          store: createDocumentEditsStore(env.DB),
          password: env.CURRICULUM_EDIT_PASSWORD || '',
        },
        log: (line) => console.error(line),
      });

      if (cmoCacheKey && cmoCache) {
        const response = await app(request);
        if (response && response.status === 200) {
          try {
            const copy = response.clone();
            const cacheHeaders = new Headers(copy.headers);
            cacheHeaders.set('cache-control', `public, max-age=${cmoTtl}`);
            await cmoCache.put(
              cmoCacheKey,
              new Response(copy.body, { status: copy.status, headers: cacheHeaders }),
            );
            const headers = new Headers(response.headers);
            headers.set('cache-control', `public, max-age=${cmoTtl}`);
            headers.set('x-cache', 'MISS');
            return new Response(response.body, { status: response.status, headers });
          } catch (err) {
            console.error(`[worker] edge cache put failed: ${err?.message || err}`);
          }
        }
        return response;
      }

      // Edge response cache for ODP routes (per-colo Cache API), on top of the
      // per-isolate in-memory cache inside createOdpClient. /ping is BYPASS.
      const cacheable = request.method === 'GET' && url.pathname.startsWith('/api/v1/odp/');
      if (cacheable) {
        try {
          const cache = caches.default;
          const cacheKey = new Request(url.toString(), { method: 'GET' });
          const hit = await cache.match(cacheKey);
          if (hit) {
            const headers = new Headers(hit.headers);
            headers.set('x-cache', 'HIT');
            return new Response(hit.body, { status: hit.status, headers });
          }
          const response = await app(request);
          if (response && response.status === 200) {
            const state = response.headers.get('x-cache');
            if (state === 'MISS' || state === 'HIT') {
              await cache.put(cacheKey, response.clone());
            }
          }
          return response;
        } catch (err) {
          console.error(`[worker] edge cache unavailable: ${err?.message || err}`);
        }
      }

      const response = await app(request);
      return (
        response ||
        new Response('Not found.\n', {
          status: 404,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        })
      );
    } catch (err) {
      console.error(`[worker] unexpected error: ${err?.stack || err}`);
      return new Response(
        JSON.stringify({ error: { code: 'internal_error', message: 'Internal server error.' } }),
        {
          status: 500,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
            'access-control-allow-origin': '*',
            'x-content-type-options': 'nosniff',
          },
        },
      );
    }
  },
};
