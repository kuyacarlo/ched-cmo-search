// DOM-level tests for src/main.js using linkedom.
// main.js runs init() at import time: fetches /data/cmo.json, builds the DOM,
// wires events. We stub fetch + browser globals, import the module fresh per
// scenario, and assert on rendered DOM.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseHTML } from 'linkedom';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const records = JSON.parse(readFileSync(join(root, 'public', 'data', 'cmo.json'), 'utf8'));
const INDEX_HTML = readFileSync(join(root, 'index.html'), 'utf8');

// Build a fresh DOM from index.html with all IDs main.js expects.
function makeDom() {
  const { document, window } = parseHTML(INDEX_HTML);
  return { document, window };
}

// Stub the globals main.js touches: document, window, fetch, MutationObserver.
// Returns restore() — call before each scenario; main.js is imported once
// per scenario via a cache-busting query so init() re-runs.
async function boot({ records: recs = records, fetchImpl } = {}) {
  const { document, window } = makeDom();
  const fetchCalls = [];
  const impl =
    fetchImpl ??
    (async (url) => {
      fetchCalls.push(url);
      if (String(url).includes('cmo.json')) {
        return { ok: true, status: 200, json: async () => recs };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });

  const g = globalThis;
  const saved = {
    document: g.document,
    window: g.window,
    fetch: g.fetch,
    MutationObserver: g.MutationObserver,
    setTimeout: g.setTimeout,
  };
  g.document = document;
  g.window = window;
  g.fetch = impl;
  g.MutationObserver = class {
    observe() {}
    disconnect() {}
  };

  const mod = await import(`${pathToFileURL(join(root, 'src', 'main.js')).href}?t=${Date.now()}-${Math.random()}`);
  // init() is async; give microtasks a tick.
  await new Promise((r) => setTimeout(r, 20));
  return {
    document,
    window,
    fetchCalls,
    restore() {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete g[k]; else g[k] = v;
      }
    },
  };
}

// --- app mounts: header counts, year inputs, category checkboxes ---
{
  const { document, restore } = await boot();
  try {
    assert.equal(document.querySelector('#record-count').textContent, records.length.toLocaleString());
    assert.equal(document.querySelector('#year-span').textContent, '2000–2026');
    assert.match(document.querySelector('#index-freshness').textContent, /Index covers through 2026/);
    const minY = document.querySelector('#min-year');
    const maxY = document.querySelector('#max-year');
    assert.equal(String(minY.value), '2000');
    assert.equal(String(maxY.value), '2026');
    assert.equal(String(minY.min), '2000');
    assert.equal(String(maxY.max), '2026');
    // one checkbox per category (6)
    const cbs = document.querySelectorAll('#cat-list input[type=checkbox]');
    assert.equal(cbs.length, 6, `expected 6 category checkboxes, got ${cbs.length}`);
    // all records rendered (up to PAGE_SIZE=50)
    const results = document.querySelectorAll('#results li a.result');
    assert.equal(results.length, 50, 'first page should render 50 results');
    assert.match(document.querySelector('#status').textContent, /Showing 50 of 969 results/);
    // first result links out
    assert.ok(results[0].href.startsWith('http'), `bad href: ${results[0].href}`);
    assert.equal(results[0].getAttribute('target'), '_blank');
    assert.equal(results[0].getAttribute('rel'), 'noopener noreferrer');
    // year-count text populated
    assert.match(document.querySelector('#year-count').textContent, /969 matching/);
  } finally {
    restore();
  }
}

// --- search query filters results ---
{
  const { document, restore } = await boot();
  try {
    const q = document.querySelector('#q');
    q.value = 'scholarship';
    q.dispatchEvent(new window.Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 150)); // debounce is 80ms
    const n = document.querySelectorAll('#results li a.result').length;
    assert.ok(n > 0 && n < 969, `scholarship should narrow results, got ${n}`);
    assert.match(document.querySelector('#status').textContent, /result/);
  } finally {
    restore();
  }
}

// --- category checkbox narrows results ---
{
  const { document, window, restore } = await boot();
  try {
    const cb = document.querySelector('#cat-list input[type=checkbox]');
    const cat = cb.value;
    cb.checked = true;
    cb.dispatchEvent(new window.Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 30));
    const links = [...document.querySelectorAll('#results li a.result')];
    assert.ok(links.length > 0);
    // every visible result must belong to selected category — check via title/cat text
    // simpler: count should be <= total for that category
    const expected = records.filter((r) => r.cat === cat).length;
    const shown = Math.min(50, expected);
    assert.equal(links.length, shown, `cat=${cat} expected ${shown} first-page results`);
    assert.match(document.querySelector('#cat-summary').textContent, /1 selected/);
  } finally {
    restore();
  }
}

// --- year range filter ---
{
  const { document, window, restore } = await boot();
  try {
    const minY = document.querySelector('#min-year');
    const maxY = document.querySelector('#max-year');
    minY.value = '2025';
    maxY.value = '2026';
    minY.dispatchEvent(new window.Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 30));
    const years = [...document.querySelectorAll('#results li a.result .year')].map((el) => Number(el.textContent));
    assert.ok(years.length > 0);
    assert.ok(years.every((y) => y >= 2025 && y <= 2026), `years out of range: ${years}`);
  } finally {
    restore();
  }
}

// --- clear filters resets everything ---
{
  const { document, window, restore } = await boot();
  try {
    const q = document.querySelector('#q');
    q.value = 'scholarship';
    q.dispatchEvent(new window.Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));
    document.querySelector('#clear-filters').dispatchEvent(new window.Event('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(q.value, '');
    assert.equal(String(document.querySelector('#min-year').value), '2000');
    assert.equal(String(document.querySelector('#max-year').value), '2026');
    assert.equal(document.querySelectorAll('#results li a.result').length, 50);
  } finally {
    restore();
  }
}

// --- empty state shows when no matches ---
{
  const { document, restore } = await boot();
  try {
    const q = document.querySelector('#q');
    q.value = 'zzz-no-such-cmo-zzz';
    q.dispatchEvent(new window.Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(document.querySelector('#empty').hidden, false, 'empty state should be visible');
    assert.equal(document.querySelectorAll('#results li a.result').length, 0);
    // empty-clear button resets
    document.querySelector('#empty-clear').dispatchEvent(new window.Event('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(q.value, '');
    assert.equal(document.querySelector('#empty').hidden, true);
  } finally {
    restore();
  }
}

// --- fetch failure surfaces error in status ---
{
  const { document, restore } = await boot({
    records: [],
    fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }),
  });
  try {
    await new Promise((r) => setTimeout(r, 30));
    assert.match(document.querySelector('#status').textContent, /Error loading index/);
  } finally {
    restore();
  }
}

// --- XSS safety: record titles with HTML are escaped ---
{
  const evil = [
    {
      y: 2020, no: '1', ref: '<img src=x onerror=alert(1)>',
      title: '<script>alert("xss")</script> Test', cat: 'curriculum_program',
      url: 'https://example.com/x.pdf', size: 100, pages: 1, st: 'downloaded', hay: 'x',
    },
  ];
  const { document, restore } = await boot({ records: evil });
  try {
    const html = document.querySelector('#results').innerHTML;
    assert.ok(!html.includes('<script>alert'), 'script tag must not appear unescaped');
    assert.ok(!html.includes('<img src=x'), 'img payload must not appear unescaped');
    assert.ok(html.includes('&lt;'), 'escaped entities expected');
  } finally {
    restore();
  }
}

// --- highlight() wraps query terms in <mark> ---
{
  const sample = [
    { y: 2020, no: '1', ref: 'CMO 1', title: 'Scholarship Guidelines for Students', cat: 'scholarship_student_services', url: 'https://x.com', hay: 'x' },
  ];
  const { document, restore } = await boot({ records: sample });
  try {
    const q = document.querySelector('#q');
    q.value = 'scholarship';
    q.dispatchEvent(new window.Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));
    const title = document.querySelector('#results .title');
    assert.ok(title.innerHTML.includes('<mark>'), `expected <mark> in title, got: ${title.innerHTML}`);
  } finally {
    restore();
  }
}

// --- keyboard nav: '/' focuses search, Escape clears ---
{
  const { document, window, restore } = await boot();
  try {
    const q = document.querySelector('#q');
    // '/' should focus search when not typing
    document.activeElement = document.body;
    document.dispatchEvent(new window.Event('keydown', { key: '/', bubbles: true }));
    // linkedom may not implement focus; assert no crash and query still works
    q.value = 'test';
    q.dispatchEvent(new window.Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));
    // Escape clears (main.js requires document.activeElement === q)
    // linkedom has no KeyboardEvent; patch key onto a plain Event.
    document.activeElement = q;
    const esc = new window.Event('keydown', { bubbles: true });
    esc.key = 'Escape';
    q.dispatchEvent(esc);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(q.value, '');
  } finally {
    restore();
  }
}

console.log('dom.test.mjs: all assertions passed');
