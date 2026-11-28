// Integration test: verify the built dist/ artifact is coherent — index.html
// references existing assets, cmo.json is valid, and the bundled JS contains
// the search logic (no unresolved imports, no obvious build breakage).
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

assert.ok(existsSync(dist), 'dist/ must exist — run `pnpm build` first');
const html = readFileSync(join(dist, 'index.html'), 'utf8');

// --- index.html references resolve to real files ---
const refs = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
assert.ok(refs.length >= 2, 'expected script + stylesheet refs in dist/index.html');
for (const ref of refs) {
  const p = join(dist, ref);
  assert.ok(existsSync(p), `referenced asset missing: ${ref}`);
  assert.ok(readFileSync(p).length > 100, `asset suspiciously small: ${ref}`);
}

// --- bundled JS is self-contained: contains search markers, no bare imports ---
const jsFile = readdirSync(join(dist, 'assets')).find((f) => f.endsWith('.js'));
assert.ok(jsFile, 'no JS bundle in dist/assets');
const js = readFileSync(join(dist, 'assets', jsFile), 'utf8');
for (const marker of ['cmo.json', 'min-year', 'cat-list', 'record-count', 'year-span']) {
  assert.ok(js.includes(marker), `bundle missing marker: ${marker}`);
}
// no leftover ESM imports of src files
assert.ok(!/from\s+['"]\.\/search\.js['"]/.test(js), 'bundle should be inlined, not import src');

// --- dist/data/cmo.json matches public/data/cmo.json ---
const distJson = JSON.parse(readFileSync(join(dist, 'data', 'cmo.json'), 'utf8'));
const pubJson = JSON.parse(readFileSync(join(root, 'public', 'data', 'cmo.json'), 'utf8'));
assert.deepEqual(distJson, pubJson, 'dist data must equal freshly built public data');
assert.ok(distJson.length > 900);

// --- HTML sanity ---
assert.match(html, /<title>CHED CMO Search/);
assert.match(html, /id="q"/);
assert.match(html, /id="results"/);
assert.match(html, /id="empty"/);
assert.match(html, /id="cat-list"/);
// module script tag present
assert.match(html, /<script type="module"[^>]*src="\/assets\//);

console.log(`dist.test.mjs: all assertions passed (${distJson.length} records, bundle ${jsFile})`);
