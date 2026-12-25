import { search, categoryLabel, yearRange, facets } from './search.js';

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
const clearBtn = $('#clear-filters');
const emptyClearBtn = $('#empty-clear');
const yearCountEl = $('#year-count');

function fmtSize(bytes) {
  if (!bytes) return '';
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function highlight(title, query) {
  // Escape, then wrap matched terms in <mark>. Safe because input is textContent-built.
  const esc = escapeHtml(title);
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

function currentFilters() {
  return {
    q: q.value,
    minYear: parseInt(minYear.value, 10) || -Infinity,
    maxYear: parseInt(maxYear.value, 10) || Infinity,
    cats: state.cats,
  };
}

function render(results, query) {
  resultsEl.innerHTML = '';
  const slice = results.slice(0, state.shown);
  const frag = document.createDocumentFragment();

  for (const { record: r } of slice) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.className = 'result';
    a.href = r.pdf || r.url;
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

// Refresh category counts (each ignores the cat filter so counts stay stable).
function updateCatCounts() {
  const { cats: counts } = facets(state.records, currentFilters());
  for (const label of catListEl.querySelectorAll('label')) {
    const cb = label.querySelector('input');
    const count = counts[cb.value] || 0;
    let countEl = label.querySelector('.count');
    if (!countEl) {
      countEl = document.createElement('span');
      countEl.className = 'count';
      label.appendChild(countEl);
    }
    countEl.textContent = count;
    label.classList.toggle('zero', count === 0 && !cb.checked);
  }
}

// Matching CMOs in the selected year range — shown under the year inputs.
function updateYearCount() {
  const { years } = facets(state.records, {
    ...currentFilters(),
    minYear: -Infinity,
    maxYear: Infinity,
  });
  const f = currentFilters();
  let n = 0;
  for (const [y, c] of Object.entries(years)) {
    const yr = Number(y);
    if (yr >= f.minYear && yr <= f.maxYear) n += c;
  }
  yearCountEl.textContent = `${n.toLocaleString()} matching`;
}

let currentResults = [];
let currentQuery = '';

function run() {
  const filters = currentFilters();
  currentQuery = q.value;
  currentResults = search(state.records, filters);
  state.shown = PAGE_SIZE;
  render(currentResults, currentQuery);
  updateCatCounts();
  updateYearCount();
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

function clearFilters() {
  q.value = '';
  const [lo, hi] = yearRange(state.records);
  minYear.value = lo;
  maxYear.value = hi;
  state.cats.clear();
  catSummaryEl.textContent = '(all)';
  for (const cb of catListEl.querySelectorAll('input')) cb.checked = false;
  run();
  q.focus();
}

// Keyboard navigation: j/k or arrows move through results, Enter opens.
function setupKeyboardNav() {
  let activeIndex = -1;
  const links = () => [...resultsEl.querySelectorAll('a.result')];

  function setActive(i) {
    const items = links();
    if (items.length === 0) return;
    activeIndex = (i + items.length) % items.length;
    items.forEach((el, idx) => el.classList.toggle('active', idx === activeIndex));
    items[activeIndex].scrollIntoView({ block: 'nearest' });
  }

  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (e.key === '/' && !typing) {
      e.preventDefault();
      q.focus();
      return;
    }
    if (e.key === 'Escape' && document.activeElement === q) {
      q.value = '';
      run();
      return;
    }
    if (typing && document.activeElement !== q) return;
    if (document.activeElement === q && (e.key === 'ArrowDown' || e.key === 'j')) {
      e.preventDefault();
      setActive(0);
      return;
    }
    if (activeIndex < 0) return;
    if (e.key === 'ArrowDown' || e.key === 'j') {
      e.preventDefault();
      setActive(activeIndex + 1);
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      e.preventDefault();
      setActive(activeIndex - 1);
    } else if (e.key === 'Enter' && document.activeElement !== q) {
      const items = links();
      if (items[activeIndex]) {
        e.preventDefault();
        window.open(items[activeIndex].href, '_blank', 'noopener');
      }
    }
  });

  // Reset active item whenever results re-render.
  const observer = new MutationObserver(() => {
    activeIndex = -1;
    for (const el of resultsEl.querySelectorAll('.active')) el.classList.remove('active');
  });
  observer.observe(resultsEl, { childList: true });
}

async function init() {
  const res = await fetch('/data/cmo.json');
  if (!res.ok) throw new Error(`Failed to load data: ${res.status}`);
  state.records = await res.json();

  const [lo, hi] = yearRange(state.records);
  $('#record-count').textContent = state.records.length.toLocaleString();
  $('#year-span').textContent = `${lo}–${hi}`;
  // Pin data freshness so users can tell a missing CMO (data gap) from a
  // search miss. Derived from the newest record actually in the index.
  const currentYear = new Date().getFullYear();
  const freshnessEl = $('#index-freshness');
  freshnessEl.textContent = `Index covers through ${hi}.`;
  freshnessEl.classList.toggle('stale', hi < currentYear - 1);
  minYear.value = lo;
  maxYear.value = hi;
  minYear.min = lo;
  minYear.max = hi;
  maxYear.min = lo;
  maxYear.max = hi;

  buildCategoryFilter();
  setupKeyboardNav();

  let t;
  q.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(run, 80);
  });
  minYear.addEventListener('input', run);
  maxYear.addEventListener('input', run);
  clearBtn.addEventListener('click', clearFilters);
  emptyClearBtn.addEventListener('click', clearFilters);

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
