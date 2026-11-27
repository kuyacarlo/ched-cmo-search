import { search, categoryLabel, yearRange } from './search.js';

const PAGE_SIZE = 50;

const state = {
  records: [],
  shown: PAGE_SIZE,
  cats: new Set(), // empty = all
};

const $ = (sel) => document.querySelector(sel);
const q = $('#q');
const minYear = $('#min-year');
const maxYear = $('#max-year');
const resultsEl = $('#results');
const statusEl = $('#status');
const emptyEl = $('#empty');
const catListEl = $('#cat-list');
const catSummaryEl = $('#cat-summary');

function fmtSize(bytes) {
  if (!bytes) return '';
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function highlight(title, query) {
  // Escape, then wrap matched terms in <mark>. Safe because input is textContent-built.
  const esc = title
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const phrase = query.trim();
  if (!phrase) return esc;
  const tokens = phrase.toLowerCase().split(/\s+/).filter(Boolean);
  let out = esc;
  // Mark the longest tokens first to avoid nested marks.
  const sorted = [...tokens].sort((a, b) => b.length - a.length);
  for (const t of sorted) {
    const re = new RegExp(
      `(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`,
      'gi',
    );
    out = out.replace(re, '<mark>$1</mark>');
  }
  return out;
}

function render(results, query) {
  resultsEl.innerHTML = '';
  const slice = results.slice(0, state.shown);
  const frag = document.createDocumentFragment();

  for (const { record: r } of slice) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.className = 'result';
    a.href = r.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';

    const metaBits = [];
    if (r.size) metaBits.push(fmtSize(r.size));
    if (r.pages) metaBits.push(`${r.pages} p.`);
    if (r.st && r.st !== 'downloaded') metaBits.push(r.st.replace(/_/g, ' '));

    a.innerHTML = `
      <div class="top">
        <span class="ref">${escapeHtml(r.ref)}</span>
        <span class="year">${r.y}</span>
        <span class="cat">${escapeHtml(categoryLabel(r.cat))}</span>
      </div>
      <div class="title">${highlight(r.title, query)}</div>
      ${metaBits.length ? `<div class="meta">${metaBits.join(' · ')}</div>` : ''}
    `;
    li.appendChild(a);
    frag.appendChild(li);
  }
  resultsEl.appendChild(frag);

  const total = results.length;
  statusEl.textContent =
    total === 0
      ? ''
      : `Showing ${Math.min(state.shown, total)} of ${total} result${total === 1 ? '' : 's'}` +
        (total > state.shown ? ' — scroll or press Load more' : '');
  emptyEl.hidden = total !== 0;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let currentResults = [];
let currentQuery = '';

function run() {
  const filters = {
    q: q.value,
    minYear: parseInt(minYear.value, 10) || -Infinity,
    maxYear: parseInt(maxYear.value, 10) || Infinity,
    cats: state.cats,
  };
  currentQuery = q.value;
  currentResults = search(state.records, filters);
  state.shown = PAGE_SIZE;
  render(currentResults, currentQuery);
}

function loadMore() {
  state.shown += PAGE_SIZE;
  render(currentResults, currentQuery);
}

function buildCategoryFilter() {
  const cats = [...new Set(state.records.map((r) => r.cat))].sort();
  for (const cat of cats) {
    const label = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = cat;
    cb.addEventListener('change', () => {
      if (cb.checked) state.cats.add(cat);
      else state.cats.delete(cat);
      catSummaryEl.textContent =
        state.cats.size === 0 ? '(all)' : `(${state.cats.size} selected)`;
      run();
    });
    label.append(cb, document.createTextNode(categoryLabel(cat)));
    catListEl.appendChild(label);
  }
}

async function init() {
  const res = await fetch('/data/cmo.json');
  if (!res.ok) throw new Error(`Failed to load data: ${res.status}`);
  state.records = await res.json();

  const [lo, hi] = yearRange(state.records);
  $('#record-count').textContent = state.records.length.toLocaleString();
  $('#year-span').textContent = `${lo}–${hi}`;
  minYear.value = lo;
  maxYear.value = hi;
  minYear.min = lo;
  maxYear.max = hi;

  buildCategoryFilter();

  let t;
  q.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(run, 80);
  });
  minYear.addEventListener('input', run);
  maxYear.addEventListener('input', run);

  // Infinite-scroll-ish: load more when near bottom.
  window.addEventListener('scroll', () => {
    if (
      window.innerHeight + window.scrollY >=
        document.body.offsetHeight - 400 &&
      state.shown < currentResults.length
    ) {
      loadMore();
    }
  });

  run();
}

init().catch((err) => {
  statusEl.textContent = `Error loading index: ${err.message}`;
  console.error(err);
});
