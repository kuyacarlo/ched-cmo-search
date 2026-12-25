#!/usr/bin/env node
// Upload the local CHED CMO PDF corpus to the Cloudflare R2 bucket.
//
// Object key layout: pdfs/<year>/<basename>.pdf — matches the Worker route
// `/cmo/<year>/<percent-encoded-basename>.pdf`.
//
// Usage:
//   CLOUDFLARE_ACCOUNT_ID=... node scripts/upload-r2.mjs [--concurrency 8]
// Run from the repo root on a machine that has downloads/ and Wrangler auth.

import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const downloads = join(root, 'downloads');
const bucket = 'ched-cmo-pdfs';

const args = process.argv.slice(2);
let concurrency = 8;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--concurrency' && args[i + 1]) concurrency = Number(args[++i]);
}
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16) {
  console.error('concurrency must be an integer from 1 through 16');
  process.exit(2);
}

const files = [];
for (const yearEntry of readdirSync(downloads, { withFileTypes: true })) {
  if (!yearEntry.isDirectory()) continue;
  const year = yearEntry.name;
  const yearDir = join(downloads, year);
  for (const file of readdirSync(yearDir)) {
    if (!file.toLowerCase().endsWith('.pdf')) continue;
    const path = join(yearDir, file);
    const size = statSync(path).size;
    files.push({ year, file, path, size, key: `pdfs/${year}/${file}` });
  }
}
files.sort((a, b) => a.key.localeCompare(b.key));
if (files.length === 0) {
  console.error('No PDFs found under downloads/<year>/*.pdf');
  process.exit(1);
}

console.log(`Uploading ${files.length} PDFs to R2 bucket ${bucket} (concurrency ${concurrency})`);

function uploadOne(item, attempt = 1) {
  return new Promise((resolve) => {
    const child = spawn(
      'pnpm',
      [
        'exec',
        'wrangler',
        'r2',
        'object',
        'put',
        `${bucket}/${item.key}`,
        '--file',
        item.path,
        '--content-type',
        'application/pdf',
        '--cache-control',
        'public, max-age=31536000, immutable',
        '--remote',
      ],
      {
        cwd: root,
        env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID || '04a311dd63265e896ca15a8e8124f144' },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let output = '';
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('error', async (err) => {
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 1000 * attempt));
        resolve(await uploadOne(item, attempt + 1));
      } else {
        resolve({ ...item, ok: false, attempts: attempt, error: err.message });
      }
    });
    child.on('close', async (code) => {
      if (code === 0) {
        resolve({ ...item, ok: true, attempts: attempt });
      } else if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 1500 * attempt));
        resolve(await uploadOne(item, attempt + 1));
      } else {
        resolve({
          ...item,
          ok: false,
          attempts: attempt,
          error: `exit ${code}: ${output.trim().split('\n').slice(-3).join(' | ')}`,
        });
      }
    });
  });
}

const startedAt = new Date();
let next = 0;
let completed = 0;
let uploadedBytes = 0;
const failures = [];

async function worker() {
  while (true) {
    const i = next++;
    if (i >= files.length) return;
    const item = files[i];
    const result = await uploadOne(item);
    completed++;
    if (result.ok) {
      uploadedBytes += item.size;
    } else {
      failures.push(result);
      console.error(`FAILED ${item.key}: ${result.error}`);
    }
    if (completed % 25 === 0 || completed === files.length) {
      const pct = ((completed / files.length) * 100).toFixed(1);
      console.log(`[${completed}/${files.length} ${pct}%] ${(uploadedBytes / 1024 ** 3).toFixed(2)} GiB uploaded`);
    }
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));
const finishedAt = new Date();

const report = {
  bucket,
  files: files.length,
  uploaded: files.length - failures.length,
  failed: failures.length,
  localBytes: files.reduce((sum, f) => sum + f.size, 0),
  uploadedBytes,
  startedAt: startedAt.toISOString(),
  finishedAt: finishedAt.toISOString(),
  durationSeconds: Math.round((finishedAt - startedAt) / 1000),
  failures: failures.map(({ key, size, attempts, error }) => ({ key, size, attempts, error })),
};
mkdirSync(join(root, '.task'), { recursive: true });
writeFileSync(join(root, '.task', 'r2-upload-report.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
process.exit(failures.length === 0 ? 0 : 1);
