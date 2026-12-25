#!/usr/bin/env node
// Public API server for the CHED CMO corpus and the BetterGov ODP wrapper.
//
//   pnpm api:index   # build backend/data/cmo.sqlite from the corpus
//   pnpm api         # serve /api/v1 and /api/v1/odp (+ dist/ when built)
//
// Configure with env vars: PORT, HOST, CMO_DB_PATH, STATIC_DIR,
// ODP_UPSTREAM_ORIGIN, ODP_CACHE_TTL_MS, ODP_CACHE_MAX_ENTRIES, ODP_TIMEOUT_MS.
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiServer } from './src/server.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function numberEnv(name) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`${name} must be a number, got "${raw}".`);
  }
  return value;
}

function parsePort(raw) {
  if (raw === undefined || raw === '') return 8787;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be an integer from 0 through 65535, got "${raw}".`);
  }
  return port;
}

async function main() {
  const port = parsePort(process.env.PORT);
  const host = process.env.HOST || '127.0.0.1';
  const dbPath = process.env.CMO_DB_PATH
    ? resolve(process.env.CMO_DB_PATH)
    : join(root, 'backend', 'data', 'cmo.sqlite');

  let staticDir = null;
  if (process.env.STATIC_DIR) {
    staticDir = resolve(process.env.STATIC_DIR);
  } else {
    const dist = join(root, 'dist');
    if (existsSync(join(dist, 'index.html'))) staticDir = dist;
  }

  const odp = {};
  if (process.env.ODP_UPSTREAM_ORIGIN) odp.origin = process.env.ODP_UPSTREAM_ORIGIN;
  const cacheTtl = numberEnv('ODP_CACHE_TTL_MS');
  if (cacheTtl !== undefined) odp.cacheTtlMs = cacheTtl;
  const cacheMax = numberEnv('ODP_CACHE_MAX_ENTRIES');
  if (cacheMax !== undefined) odp.cacheMaxEntries = cacheMax;
  const timeout = numberEnv('ODP_TIMEOUT_MS');
  if (timeout !== undefined) odp.timeoutMs = timeout;

  const app = createApiServer({
    dbPath,
    staticDir,
    odp,
    log: (line) => console.error(line),
  });

  const address = await app.listen({ port, host });
  console.log(
    `CHED CMO + BetterGov ODP API listening on http://${address.address}:${address.port}`,
  );
  console.log(`  discovery: http://${address.address}:${address.port}/api/v1`);
  console.log(`  ODP base:  http://${address.address}:${address.port}/api/v1/odp`);
  if (staticDir) console.log(`  static UI: ${staticDir}`);

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      console.error(`shutdown after ${signal} failed: ${err.message}`);
      process.exit(1);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error(`api server failed: ${err.message}`);
  process.exit(1);
});
