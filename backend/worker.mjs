// Cloudflare Worker entry point: serves the CMO + BetterGov ODP API on
// /api/* from D1; static assets (dist/) are served by Workers Static Assets
// for every other path (see wrangler.jsonc).
import odpSchema from './odp-openapi.json' with { type: 'json' };
import { createApiApp } from './src/app.mjs';
import { createD1Corpus, loadD1CorpusInfo } from './src/d1-corpus.mjs';
import { createOdpClient } from './src/odp.mjs';

let infoPromise = null;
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
  if (!infoPromise) {
    infoPromise = loadD1CorpusInfo(db).catch((err) => {
      infoPromise = null;
      throw err;
    });
  }
  return infoPromise;
}

export default {
  async fetch(request, env) {
    try {
      const info = await getInfo(env.DB);
      const corpus = createD1Corpus(env.DB, info);
      const app = createApiApp({
        corpus,
        odp: getOdpClient(env),
        log: (line) => console.error(line),
      });

      // Edge response cache for ODP routes (per-colo Cache API), on top of the
      // per-isolate in-memory cache inside createOdpClient. /ping is BYPASS.
      const url = new URL(request.url);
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
