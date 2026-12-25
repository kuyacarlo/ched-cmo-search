// Standalone Node.js HTTP server for the CMO + BetterGov ODP API. Serves the
// same app as the Cloudflare Worker (worker.mjs) and optionally static files
// from dist/.
import http from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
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
      const response = await app(new Request(url, init));
      if (response) {
        await sendWebResponse(res, response);
        return;
      }
      serveStatic(req, res, normalizePath(url.pathname), staticDir);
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
