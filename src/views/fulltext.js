// Full-text OCR search screen backed by /api/v1/search.
import { categoryLabel, formatNumber, seriesYears } from '../catalog.js';
import { highlightTerms } from '../markdown.js';
import { routeHref } from '../router.js';
import {
  emptyBlock,
  errorBlock,
  errorMessage,
  escapeHtml,
  formatScore,
  icon,
  loadingBlock,
} from '../ui.js';
import { resolveCategories, sanitizeCategory, sanitizeYear } from './shared.js';

const EXAMPLES = [
  { label: 'teacher education', q: 'teacher education' },
  { label: 'curriculum', q: 'curriculum' },
  { label: 'Centers of Excellence', q: 'Centers of Excellence' },
];

export function mountFulltext(root, ctx) {
  const { api, discovery } = ctx;
  const categories = resolveCategories(discovery);
  const years = discovery?.years || null;
  const yearList = years ? seriesYears(years) : [];
  const hasQParam = Object.prototype.hasOwnProperty.call(ctx.query, 'q');
  const state = {
    q: hasQParam ? String(ctx.query.q || '').trim() : 'teacher education',
    year: sanitizeYear(ctx.query.year, years),
    category: sanitizeCategory(ctx.query.category, categories),
    controller: null,
    destroyed: false,
    seq: 0,
  };

  root.innerHTML = `
    <section class="wrap fulltext-hero hero-border">
      <div class="fulltext-head">
        <span class="eyebrow">FULL-TEXT OCR SEARCH${discovery ? ` · ${escapeHtml(formatNumber(discovery.records))} RECORDS` : ''}</span>
        <h1 class="display">Search inside every CMO page.</h1>
        <p class="lede">Query exact phrases, section numbers, and curriculum unit tables across all ${discovery ? escapeHtml(formatNumber(discovery.records)) : 'indexed'} OCR-extracted CHED Memorandum Orders.</p>
      </div>

      <div class="search-card">
        <form class="fulltext-form" role="search" novalidate>
          <div class="search-field search-field-lg">
            ${icon('document_scanner', 'input-icon')}
            <label class="sr-only" for="ocr-search-input">Search full text</label>
            <input id="ocr-search-input" type="search" autocomplete="off" value="${escapeHtml(state.q)}" placeholder="Search OCR text..." />
            <button type="submit" class="btn-primary">
              <span>Search OCR</span>${icon('arrow_forward', 'btn-icon')}
            </button>
          </div>
          <div class="fulltext-filters">
            <label class="filter-select">
              <span class="filter-select-label">YEAR</span>
              <select data-year-select>
                <option value="">Any year</option>
                ${yearList.map((y) => `<option value="${y}"${String(y) === String(state.year) ? ' selected' : ''}>${y}</option>`).join('')}
              </select>
            </label>
            <label class="filter-select">
              <span class="filter-select-label">CATEGORY</span>
              <select data-category-select>
                <option value="">All categories</option>
                ${categories
                  .map(
                    (slug) =>
                      `<option value="${escapeHtml(slug)}"${slug === state.category ? ' selected' : ''}>${escapeHtml(categoryLabel(slug))}</option>`,
                  )
                  .join('')}
              </select>
            </label>
          </div>
        </form>
        <div class="fulltext-summary-row">
          <div class="fulltext-summary-left">
            <span data-summary class="tabular">…</span>
            <span class="summary-dot" aria-hidden="true">·</span>
            <div class="example-chips" data-example-chips>
              ${EXAMPLES.map(
                (example) =>
                  `<button type="button" class="ocr-chip${example.q.toLowerCase() === state.q.toLowerCase() ? ' active' : ''}" data-example-q="${escapeHtml(example.q)}">${escapeHtml(example.label)}</button>`,
              ).join('')}
            </div>
          </div>
          <span class="mono-muted tabular" data-latency></span>
        </div>
        <p class="helper">The search API returns at most 10 results per query. Results are ranked by relevance across titles, references, and OCR text.</p>
      </div>
    </section>

    <section class="wrap fulltext-results">
      <p class="sr-only" role="status" aria-live="polite" data-live-status></p>
      <div class="passage-list" data-results></div>
    </section>
  `;

  const form = root.querySelector('.fulltext-form');
  const input = root.querySelector('#ocr-search-input');
  const yearSelect = root.querySelector('[data-year-select]');
  const categorySelect = root.querySelector('[data-category-select]');
  const summaryEl = root.querySelector('[data-summary]');
  const latencyEl = root.querySelector('[data-latency]');
  const chipsEl = root.querySelector('[data-example-chips]');
  const resultsEl = root.querySelector('[data-results]');
  const liveStatus = root.querySelector('[data-live-status]');

  function syncUrl({ push = false } = {}) {
    const href = routeHref('fulltext', {
      q: state.q || undefined,
      year: state.year || undefined,
      category: state.category || undefined,
    });
    if (push) ctx.pushUrl(href);
    else ctx.replaceUrl(href);
  }

  function updateChips() {
    for (const chip of chipsEl.querySelectorAll('[data-example-q]')) {
      const active = chip.dataset.exampleQ.toLowerCase() === state.q.toLowerCase();
      chip.classList.toggle('active', active);
      chip.setAttribute('aria-pressed', String(active));
    }
  }

  function passageHtml(doc, index, query) {
    const refClass = index === 0 ? 'ref-chip-blue' : 'ref-chip';
    const score = Number.isFinite(doc.score) ? `<span class="mono-muted tabular">score ${escapeHtml(formatScore(doc.score))}</span>` : '';
    const snippet = doc.snippet
      ? `<p class="passage-snippet">“${highlightTerms(doc.snippet, query)}”</p>`
      : '';
    return `<article class="passage-card">
      <div class="passage-top">
        <div class="passage-chips">
          <span class="${refClass} tabular">${escapeHtml(doc.cmoReference)}</span>
          <span class="outline-chip tabular">${escapeHtml(doc.year ?? '')}</span>
        </div>
        ${score}
      </div>
      <h2 class="passage-title">${escapeHtml(doc.title)}</h2>
      ${snippet}
      <div class="passage-foot">
        <span class="mono-muted">${escapeHtml(categoryLabel(doc.category))}</span>
        <a href="${routeHref('orders', { id: doc.id })}" class="text-link-strong">Open in reader →</a>
      </div>
    </article>`;
  }

  async function runSearch({ push = false, fromUrl = false } = {}) {
    if (state.controller) state.controller.abort();
    const seq = ++state.seq;
    if (!fromUrl) {
      state.q = input.value.trim();
      state.year = yearSelect.value;
      state.category = categorySelect.value;
      syncUrl({ push });
    }
    updateChips();

    if (!state.q) {
      summaryEl.textContent = 'Enter a search term to search full text.';
      latencyEl.textContent = '';
      resultsEl.innerHTML = emptyBlock('<p>Search for a phrase, section number, or policy topic above.</p>');
      liveStatus.textContent = 'No query entered.';
      return;
    }
    if (state.q.length < 2) {
      summaryEl.textContent = 'Enter at least 2 characters to search.';
      latencyEl.textContent = '';
      resultsEl.innerHTML = emptyBlock('<p>Search terms must be at least 2 characters long.</p>');
      liveStatus.textContent = 'Query too short.';
      input.focus();
      return;
    }

    const controller = new AbortController();
    state.controller = controller;
    summaryEl.textContent = `Searching for “${state.q}”…`;
    latencyEl.textContent = '';
    resultsEl.innerHTML = loadingBlock('Searching OCR text…');
    liveStatus.textContent = `Searching for ${state.q}.`;

    const started = performance.now();
    try {
      const res = await api.search(
        { q: state.q, year: state.year || undefined, category: state.category || undefined, limit: 10 },
        { signal: controller.signal },
      );
      if (seq !== state.seq || state.destroyed) return;
      const elapsed = Math.max(0, Math.round(performance.now() - started));
      latencyEl.textContent = `Query time: ${elapsed}ms`;

      const count = res.items.length;
      const matching = res.meta.matching === 'any' ? 'partial word match' : 'all words matched';
      summaryEl.innerHTML = `Showing <strong>${formatNumber(count)}</strong> matching passage${count === 1 ? '' : 's'} for <strong>“${escapeHtml(state.q)}”</strong> <span class="summary-mode">(${escapeHtml(matching)})</span>`;
      liveStatus.textContent = `${count} results for ${state.q}.`;

      if (count === 0) {
        const hasFilters = Boolean(state.year || state.category);
        resultsEl.innerHTML = emptyBlock(
          `<p>No passages match “${escapeHtml(state.q)}”. Try fewer words or a broader phrase${hasFilters ? ', or clear the year/category filter' : ''}.</p>
           ${hasFilters ? '<button type="button" class="btn-outline btn-xs" data-clear-filters>Clear year &amp; category</button>' : ''}`,
        );
        return;
      }
      resultsEl.innerHTML = res.items.map((doc, index) => passageHtml(doc, index, state.q)).join('');
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (seq !== state.seq || state.destroyed) return;
      summaryEl.textContent = `Search failed for “${state.q}”.`;
      resultsEl.innerHTML = errorBlock(errorMessage(err), { retry: true });
      liveStatus.textContent = `Search failed: ${errorMessage(err)}`;
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    runSearch({ push: true });
  });

  yearSelect.addEventListener('change', () => runSearch({ push: true }));
  categorySelect.addEventListener('change', () => runSearch({ push: true }));

  chipsEl.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-example-q]');
    if (!chip) return;
    input.value = chip.dataset.exampleQ;
    runSearch({ push: true });
  });

  resultsEl.addEventListener('click', (event) => {
    if (event.target.closest('[data-retry]')) {
      runSearch();
      return;
    }
    if (event.target.closest('[data-clear-filters]')) {
      yearSelect.value = '';
      categorySelect.value = '';
      runSearch({ push: true });
    }
  });

  if (!hasQParam) syncUrl();
  else if (ctx.query.q !== state.q || (ctx.query.year || '') !== String(state.year) || (ctx.query.category || '') !== state.category) {
    syncUrl();
  }
  runSearch({ fromUrl: true });

  return () => {
    state.destroyed = true;
    if (state.controller) state.controller.abort();
  };
}
