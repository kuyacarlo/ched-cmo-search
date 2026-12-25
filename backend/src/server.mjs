import http from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApiError, notFound } from './errors.mjs';
import {
  LIST_LIMITS,
  SEARCH_LIMITS,
  openCorpus,
  parseListParams,
  parseSearchParams,
} from './cmo.mjs';
import { ODP_PREFIX, createOdpClient } from './odp.mjs';

const BACKEND_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_DB_PATH = join(BACKEND_ROOT, 'data', 'cmo.sqlite');

export const NOTICE_CMO =
  'CHED Memorandum Orders are official CHED issuances. This independent search service is not affiliated with CHED; OCR/Markdown text and relevance scores may contain errors. Verify consequential claims against the source_url included with each result.';

const CONTENT_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
  ['.ico', 'image/x-icon'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.txt', 'text/plain; charset=utf-8'],
]);

function normalizePath(pathname) {
  if (pathname.length > 1 && pathname.endsWith('/')) return pathname.replace(/\/+$/, '');
  return pathname;
}

function commonHeaders() {
  return {
    'access-control-allow-origin': '*',
    'x-content-type-options': 'nosniff',
  };
}

function sendJson(req, res, status, body, { cacheControl = 'no-store', headers = {} } = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    ...commonHeaders(),
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': cacheControl,
    ...headers,
  });
  if (req.method === 'HEAD') res.end();
  else res.end(payload);
}

function sendRaw(req, res, status, body, contentType, { cacheControl = 'no-store', headers = {} } = {}) {
  res.writeHead(status, {
    ...commonHeaders(),
    'content-type': contentType,
    'content-length': Buffer.byteLength(body),
    'cache-control': cacheControl,
    ...headers,
  });
  if (req.method === 'HEAD') res.end();
  else res.end(body);
}

function sendText(req, res, status, text) {
  const payload = `${text}\n`;
  res.writeHead(status, {
    ...commonHeaders(),
    'content-type': 'text/plain; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
  });
  if (req.method === 'HEAD') res.end();
  else res.end(payload);
}

function errorPayload(error, odp) {
  const body = error.toBody();
  return odp ? { success: false, error: body.error } : body;
}

function sendError(req, res, err, { odp = false, log = () => {} } = {}) {
  if (res.headersSent) {
    res.end();
    return;
  }

  let apiError;
  if (err instanceof ApiError) {
    apiError = err;
  } else {
    apiError = new ApiError(500, 'internal_error', 'Internal server error.');
    log(`[api] unexpected error: ${err?.stack || err}`);
  }

  sendJson(req, res, apiError.status, errorPayload(apiError, odp), {
    headers: apiError.headers || {},
  });
}

function decodePathSegment(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw notFound('Document not found.');
  }
}

function documentSummary(row) {
  return {
    id: row.id,
    cmo_reference: row.cmo_reference,
    cmo_no: row.cmo_no,
    year: row.year,
    title: row.title,
    category: row.category,
    source_url: row.source_url,
    url: `/api/v1/documents/${row.id}`,
  };
}

function buildDiscovery(info, odp) {
  const odpInfo = odp.discovery();
  return {
    name: 'CHED CMO Search Public API',
    version: '1',
    documentation: '/api/v1',
    authentication: 'none',
    endpoints: {
      search: '/api/v1/search?dataset=cmo&q=scholarship&year=2025&limit=5',
      documents:
        '/api/v1/documents?year=2025&category=scholarship_student_services&limit=10&offset=0',
      document: '/api/v1/documents/{id}',
      fulltext: '/api/fulltext/cmo/{id}',
      bettergov: '/api/v1/odp',
    },
    datasets: ['cmo'],
    dataset_details: {
      cmo: {
        name: 'CHED Memorandum Orders',
        description:
          'CHED Memorandum Orders (CMOs) issued from 2000 through the present, with metadata and OCR/Markdown full text.',
        records: info.documents,
        years: info.years,
        categories: info.categories,
        source: 'https://legacy.ched.gov.ph/',
        updated_at: info.builtAt,
      },
    },
    limits: {
      results_per_request: SEARCH_LIMITS.maxResults,
      query_characters: SEARCH_LIMITS.maxQueryChars,
      list_results_per_request: LIST_LIMITS.maxResults,
    },
    upstream: {
      id: 'bettergov-odp',
      name: 'BetterGov Open Data Portal',
      base: ODP_PREFIX,
      upstream: odpInfo.upstream,
      schema: odpInfo.schema,
    },
    notice: NOTICE_CMO,
  };
}

function serveStatic(req, res, pathname, staticDir) {
  if (!staticDir) {
    sendText(req, res, 404, 'Not found.');
    return;
  }

  const root = resolve(staticDir);
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    sendText(req, res, 400, 'Bad request.');
    return;
  }
  if (decoded.includes('\0')) {
    sendText(req, res, 400, 'Bad request.');
    return;
  }

  const relative = decoded === '/' ? '/index.html' : decoded;
  let file = resolve(root, `.${relative}`);
  if (file !== root && !file.startsWith(`${root}${sep}`)) {
    sendText(req, res, 404, 'Not found.');
    return;
  }

  let stat = null;
  try {
    stat = statSync(file);
  } catch {}
  if (!stat || !stat.isFile()) {
    if (extname(relative) === '') {
      const fallback = resolve(root, 'index.html');
      try {
        const fsStat = statSync(fallback);
        if (fsStat.isFile()) {
          file = fallback;
          stat = fsStat;
        }
      } catch {}
    }
  }

  if (!stat || !stat.isFile()) {
    sendText(req, res, 404, 'Not found.');
    return;
  }

  const body = readFileSync(file);
  const type = CONTENT_TYPES.get(extname(file).toLowerCase()) || 'application/octet-stream';
  const cacheControl = extname(file) === '.html' ? 'no-cache' : 'public, max-age=3600';
  res.writeHead(200, {
    'content-type': type,
    'content-length': body.length,
    'cache-control': cacheControl,
    'x-content-type-options': 'nosniff',
  });
  if (req.method === 'HEAD') res.end();
  else res.end(body);
}

export function createApiServer({
  dbPath = DEFAULT_DB_PATH,
  staticDir = null,
  odp = {},
  log = () => {},
} = {}) {
  const corpus = openCorpus(dbPath);
  const odpClient = createOdpClient(odp);
  let closed = false;

  async function handleOdp(req, res, pathname, url) {
    if (pathname === ODP_PREFIX) {
      sendJson(req, res, 200, odpClient.discovery(), {
        cacheControl: 'public, max-age=300',
      });
      return;
    }

    const result = await odpClient.request(pathname, url.searchParams);
    if (!result) {
      throw new ApiError(404, 'NOT_FOUND', 'Route not found.');
    }

    sendRaw(req, res, result.status, result.body, result.contentType, {
      cacheControl: result.cache === 'BYPASS' ? 'no-store' : 'public, max-age=60',
      headers: { 'x-cache': result.cache },
    });
  }

  async function handleRequest(req, res) {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      sendJson(req, res, 400, {
        error: { code: 'bad_request', message: 'Invalid request URL.' },
      });
      return;
    }

    const pathname = normalizePath(url.pathname);
    const isOdpPath = pathname === ODP_PREFIX || pathname.startsWith(`${ODP_PREFIX}/`);

    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          ...commonHeaders(),
          'access-control-allow-methods': 'GET, HEAD, OPTIONS',
          'access-control-allow-headers': 'Content-Type',
          'access-control-max-age': '86400',
          'cache-control': 'no-store',
          'content-length': '0',
        });
        res.end();
        return;
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        throw new ApiError(
          405,
          'method_not_allowed',
          'Only GET, HEAD, and OPTIONS are supported.',
          undefined,
          { allow: 'GET, HEAD, OPTIONS' },
        );
      }

      if (isOdpPath) {
        await handleOdp(req, res, pathname, url);
        return;
      }

      if (pathname === '/api/v1') {
        sendJson(req, res, 200, buildDiscovery(corpus.info, odpClient));
        return;
      }

      if (pathname === '/api/v1/search') {
        const params = parseSearchParams(url.searchParams, corpus.info);
        const { results, matching } = corpus.search(params);
        const items = results.map((row) => ({
          id: row.id,
          score: row.score,
          cmo_reference: row.cmo_reference,
          cmo_no: row.cmo_no,
          year: row.year,
          title: row.title,
          category: row.category,
          snippet: row.snippet,
          source_url: row.source_url,
          url: `/api/v1/documents/${row.id}`,
        }));
        sendJson(req, res, 200, {
          items,
          meta: {
            dataset: params.dataset,
            query: params.q,
            year: params.year,
            category: params.category,
            limit: params.limit,
            count: items.length,
            matching,
          },
          notice: NOTICE_CMO,
        });
        return;
      }

      if (pathname === '/api/v1/documents') {
        const params = parseListParams(url.searchParams, corpus.info);
        const { items, total } = corpus.list(params);
        sendJson(req, res, 200, {
          items: items.map(documentSummary),
          meta: {
            dataset: 'cmo',
            year: params.year,
            category: params.category,
            limit: params.limit,
            offset: params.offset,
            count: items.length,
            total,
          },
          notice: NOTICE_CMO,
        });
        return;
      }

      const documentMatch = /^\/api\/v1\/documents\/([^/]+)$/.exec(pathname);
      if (documentMatch) {
        const id = decodePathSegment(documentMatch[1]);
        const row = corpus.getDocument(id);
        sendJson(req, res, 200, {
          ...documentSummary(row),
          fulltext_url: `/api/fulltext/cmo/${row.id}`,
          text_length: row.plain_text.length,
          markdown: row.markdown,
          notice: NOTICE_CMO,
        });
        return;
      }

      const fulltextMatch = /^(?:\/api\/v1|\/api)\/fulltext\/cmo\/([^/]+)$/.exec(pathname);
      if (fulltextMatch) {
        const id = decodePathSegment(fulltextMatch[1]);
        const row = corpus.getDocument(id);
        sendJson(
          req,
          res,
          200,
          { text: row.plain_text, source_url: row.source_url },
          { cacheControl: 'public, max-age=86400' },
        );
        return;
      }

      if (pathname === '/api' || pathname.startsWith('/api/')) {
        throw notFound('Route not found.');
      }

      serveStatic(req, res, pathname, staticDir);
    } catch (err) {
      sendError(req, res, err, { odp: isOdpPath, log });
    }
  }

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      sendError(req, res, err, { odp: false, log });
    });
  });

  function listen({ port = 8787, host = '127.0.0.1' } = {}) {
    return new Promise((resolvePromise, reject) => {
      const onError = (err) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        resolvePromise(server.address());
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, host);
    });
  }

  async function close() {
    if (closed) return;
    closed = true;
    await new Promise((resolvePromise, reject) => {
      if (!server.listening) {
        resolvePromise();
        return;
      }
      server.close((err) => (err ? reject(err) : resolvePromise()));
      server.closeIdleConnections?.();
    });
    corpus.close();
  }

  return {
    server,
    corpus,
    odp: odpClient,
    listen,
    close,
  };
}

export { DEFAULT_DB_PATH };
