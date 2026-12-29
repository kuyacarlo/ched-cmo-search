// Standalone Node.js HTTP server for the CMO + BetterGov ODP API. Serves the
// same app as the Cloudflare Worker (worker.mjs) and optionally static files
// from dist/.
import http from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { memoNumber, memoSlugKey } from '../../src/catalog.js';
import { createApiApp } from './app.mjs';
import { openCorpus } from './sqlite-corpus.mjs';
import { createOdpClient } from './odp.mjs';
import { loadOdpSchema } from './odp-schema.mjs';

const BACKEND_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_DB_PATH = join(BACKEND_ROOT, 'data', 'cmo.sqlite');
const ODP_SCHEMA = loadOdpSchema();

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

const REPO_ROOT = resolve(BACKEND_ROOT, '..');
const DOWNLOADS_DIR = join(REPO_ROOT, 'downloads');
const INDEX_PATH = join(REPO_ROOT, 'data', 'cmo_index.jsonl');
const RAW_MEMO_RE = /^\/(\d{4})\/(\d{1,4}[A-Za-z]?)\.(pdf|md)$/i;
const LOCAL_PDF_RE = /^\/cmo\/(\d{4})\/([^/]+\.pdf)$/i;

let localPdfByUrlCache = null;
let localPdfByYearFileCache = null;
function loadLocalPdfMaps() {
  if (localPdfByUrlCache && localPdfByYearFileCache) {
    return { byUrl: localPdfByUrlCache, byYearFile: localPdfByYearFileCache };
  }
  const byUrl = new Map();
  const byYearFile = new Map();
  try {
    const lines = readFileSync(INDEX_PATH, 'utf8').split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      const row = JSON.parse(line);
      if (row.url && row.local_pdf) {
        const url = String(row.url);
        const local = String(row.local_pdf);
        byUrl.set(url, local);
        const fn = pdfFilenameFromUrl(url);
        if (fn && row.year) byYearFile.set(`${row.year}/${fn}`, local);
      }
    }
  } catch {}
  localPdfByUrlCache = byUrl;
  localPdfByYearFileCache = byYearFile;
  return { byUrl, byYearFile };
}

function pdfFilenameFromUrl(sourceUrl) {
  try {
    const pathname = new URL(sourceUrl).pathname;
    const raw = pathname.slice(pathname.lastIndexOf('/') + 1);
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function resolveLocalPdfPath(year, sourceUrl) {
  const { byUrl } = loadLocalPdfMaps();
  const mapped = byUrl.get(String(sourceUrl || ''));
  if (mapped) {
    const abs = resolve(REPO_ROOT, mapped);
    if (abs.startsWith(`${resolve(DOWNLOADS_DIR)}${sep}`)) {
      return { abs, filename: abs.slice(abs.lastIndexOf(sep) + 1) };
    }
  }
  const filename = pdfFilenameFromUrl(sourceUrl);
  if (!filename) return null;
  return { abs: resolve(DOWNLOADS_DIR, year, filename), filename };
}

async function findMemoByYearAndSlug(corpus, year, slug) {
  const targetKey = memoSlugKey(slug);
  const yearNum = Number(year);
  const listed = await corpus.list({ year: yearNum, category: null, limit: 100, offset: 0 });
  const items = listed.items || [];
  const hit = items.find((row) => memoSlugKey(memoNumber(row)) === targetKey);
  if (!hit) return null;
  return await corpus.getDocument(hit.id);
}

function serveLocalPdfFile(req, res, year, filename) {
  if (
    !filename ||
    filename === '.' ||
    filename === '..' ||
    filename.includes('/') ||
    filename.includes('\\') ||
    filename.includes('\0')
  ) {
    sendText(res, 400, 'Invalid PDF filename.');
    return true;
  }
  const file = resolve(DOWNLOADS_DIR, year, filename);
  if (!file.startsWith(`${resolve(DOWNLOADS_DIR, year)}${sep}`)) {
    sendText(res, 400, 'Invalid PDF path.');
    return true;
  }
  let stat = null;
  try {
    stat = statSync(file);
  } catch {}
  if (!stat || !stat.isFile()) {
    sendText(res, 404, 'PDF not found.');
    return true;
  }
  const body = readFileSync(file);
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  res.writeHead(200, {
    'content-type': 'application/pdf',
    'content-length': body.length,
    'content-disposition': `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    'cache-control': 'public, max-age=3600',
    'x-content-type-options': 'nosniff',
  });
  if (req.method === 'HEAD') res.end();
  else res.end(body);
  return true;
}

async function serveRawMemo(req, res, pathname, corpus) {
  const localPdf = LOCAL_PDF_RE.exec(pathname);
  if (localPdf) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendText(res, 405, 'Method not allowed.');
      return true;
    }
    let filename;
    try {
      filename = decodeURIComponent(localPdf[2]);
    } catch {
      sendText(res, 400, 'Invalid PDF path.');
      return true;
    }
    const { byYearFile } = loadLocalPdfMaps();
    const mapped = byYearFile.get(`${localPdf[1]}/${filename}`);
    if (mapped) {
      const abs = resolve(REPO_ROOT, mapped);
      if (abs.startsWith(`${resolve(DOWNLOADS_DIR)}${sep}`)) {
        const rel = abs.slice(resolve(DOWNLOADS_DIR).length + 1).split(sep);
        return serveLocalPdfFile(req, res, rel[0], rel.slice(1).join('/'));
      }
    }
    return serveLocalPdfFile(req, res, localPdf[1], filename);
  }

  const raw = RAW_MEMO_RE.exec(pathname);
  if (!raw) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Method not allowed.');
    return true;
  }
  const [, year, slug, ext] = raw;
  const doc = await findMemoByYearAndSlug(corpus, year, slug);
  if (!doc) {
    sendText(res, 404, 'Memorandum order not found.');
    return true;
  }
  if (ext.toLowerCase() === 'md') {
    const body = Buffer.from((doc.markdown || '').trimStart(), 'utf8');
    res.writeHead(200, {
      'content-type': 'text/markdown; charset=utf-8',
      'content-length': body.length,
      'cache-control': 'public, max-age=300',
      'x-content-type-options': 'nosniff',
    });
    if (req.method === 'HEAD') res.end();
    else res.end(body);
    return true;
  }
  const resolved = resolveLocalPdfPath(year, doc.source_url);
  if (!resolved) {
    sendText(res, 404, 'PDF not found.');
    return true;
  }
  const relYear = resolved.abs.slice(resolve(DOWNLOADS_DIR).length + 1).split(sep)[0];
  return serveLocalPdfFile(req, res, relYear, resolved.filename);
}

function normalizePath(pathname) {
  if (pathname.length > 1 && pathname.endsWith('/')) return pathname.replace(/\/+$/, '');
  return pathname;
}

function sendText(res, status, text) {
  const payload = `${text}\n`;
  res.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(payload);
}

async function sendWebResponse(res, response) {
  const headers = {};
  for (const [key, value] of response.headers) headers[key] = value;
  res.writeHead(response.status, headers);
  if (response.body === null) {
    res.end();
    return;
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  res.end(buffer);
}

function serveStatic(req, res, pathname, staticDir) {
  if (!staticDir) {
    sendText(res, 404, 'Not found.');
    return;
  }

  const root = resolve(staticDir);
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    sendText(res, 400, 'Bad request.');
    return;
  }
  if (decoded.includes('\0')) {
    sendText(res, 400, 'Bad request.');
    return;
  }

  const relative = decoded === '/' ? '/index.html' : decoded;
  let file = resolve(root, `.${relative}`);
  if (file !== root && !file.startsWith(`${root}${sep}`)) {
    sendText(res, 404, 'Not found.');
    return;
  }

  let stat = null;
  try {
    stat = statSync(file);
  } catch {}
  if (stat?.isDirectory()) {
    file = resolve(file, 'index.html');
    try {
      stat = statSync(file);
    } catch {
      stat = null;
    }
  }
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
    sendText(res, 404, 'Not found.');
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
  const odpClient = createOdpClient({ schema: ODP_SCHEMA, ...odp });
  const app = createApiApp({ corpus, odp: odpClient, log });
  let closed = false;

  async function handleRequest(req, res) {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      sendText(res, 400, 'Bad request.');
      return;
    }

    try {
      const method = req.method || 'GET';
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      }
      const init = { method, headers };
      if (method !== 'GET' && method !== 'HEAD') {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        if (chunks.length > 0) init.body = Buffer.concat(chunks);
      }
      const normalized = normalizePath(url.pathname);
      if (await serveRawMemo(req, res, normalized, corpus)) return;
      const response = await app(new Request(url, init));
      if (response) {
        await sendWebResponse(res, response);
        return;
      }
      serveStatic(req, res, normalized, staticDir);
    } catch (err) {
      log(`[api] unexpected transport error: ${err?.stack || err}`);
      if (!res.headersSent) sendText(res, 500, 'Internal server error.');
      else res.end();
    }
  }

  const server = http.createServer((req, res) => {
    void handleRequest(req, res);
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
