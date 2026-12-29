// Full-text OCR search screen backed by /api/v1/search.
import { categoryLabel, formatNumber, memoPath, seriesYears } from '../catalog.js';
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
import { menuSelectHtml, mountMenuSelect, resolveCategories, sanitizeCategory, sanitizeYear } from './shared.js';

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
        <h1 class="display">Search inside every CMO page</h1>
        <p class="lede">Query exact phrases, section numbers, and curriculum unit tables across all ${discovery ? escapeHtml(formatNumber(discovery.records)) : 'indexed'} OCR-extracted CHED Memorandum Orders.</p>
      </div>

      <div class="search-card">
        <form class="fulltext-form" role="search" novalidate>
          <div class="search-field search-field-lg">
            ${icon('document_scanner', 'input-icon')}
            <label class="sr-only" for="ocr-search-input">Search full text</label>
            <input id="ocr-search-input" type="search" autocomplete="off" value="${escapeHtml(state.q)}" placeholder="Search OCR text..." />
            <button type="submit" class="btn-primary">
              <span>Search</span>${icon('arrow_forward', 'btn-icon')}
            </button>
          </div>
          <div class="fulltext-filters">
            ${menuSelectHtml({
              id: 'year',
              label: 'Year',
              ariaLabel: 'Filter by year',
              value: state.year,
              options: [
                { value: '', label: 'Any year' },
                ...yearList.map((y) => ({ value: String(y), label: String(y) })),
              ],
            })}
            ${menuSelectHtml({
              id: 'category',
              label: 'Category',
              ariaLabel: 'Filter by category',
              value: state.category,
              options: [
                { value: '', label: 'All categories' },
                ...categories.map((slug) => ({ value: slug, label: categoryLabel(slug) })),
              ],
            })}
            <button type="button" class="text-link" data-clear-filters-top${state.year || state.category ? '' : ' hidden'}>Clear filters</button>
          </div>
        </form>
        <div class="fulltext-summary-row">
          <div class="fulltext-summary-left">
            <span data-summary class="tabular">…</span>
            <div class="example-chips" data-example-chips>
              ${EXAMPLES.map(
                (example) =>
                  `<button type="button" class="ocr-chip${example.q.toLowerCase() === state.q.toLowerCase() ? ' active' : ''}" data-example-q="${escapeHtml(example.q)}">${escapeHtml(example.label)}</button>`,
              ).join('')}
            </div>
          </div>
          <span class="mono-muted tabular" data-latency></span>
        </div>
        <p class="helper">Returns at most 10 results per query.</p>
      </div>
    </section>

    <section class="wrap fulltext-results">
      <p class="sr-only" role="status" aria-live="polite" data-live-status></p>
      <div class="passage-list" data-results></div>
    </section>
  `;

  const form = root.querySelector('.fulltext-form');
  const input = root.querySelector('#ocr-search-input');
  const summaryEl = root.querySelector('[data-summary]');
  const latencyEl = root.querySelector('[data-latency]');
  const chipsEl = root.querySelector('[data-example-chips]');
  const resultsEl = root.querySelector('[data-results]');
  const clearTopBtn = root.querySelector('[data-clear-filters-top]');
  const liveStatus = root.querySelector('[data-live-status]');

  const syncClearBtn = () => {
    if (clearTopBtn) clearTopBtn.hidden = !(state.year || state.category);
  };

  const yearMenu = mountMenuSelect(root.querySelector('[data-menu-select="year"]'), {
    onPick: (value) => {
      state.year = value;
      syncClearBtn();
      runSearch({ push: true });
    },
  });
  const categoryMenu = mountMenuSelect(root.querySelector('[data-menu-select="category"]'), {
    onPick: (value) => {
      state.category = value;
      syncClearBtn();
      runSearch({ push: true });
    },
  });

  clearTopBtn?.addEventListener('click', () => {
    state.year = '';
    state.category = '';
    yearMenu.setValue('');
    categoryMenu.setValue('');
    syncClearBtn();
    runSearch({ push: true });
  });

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

  function passageHtml(doc, query) {
    const score = Number.isFinite(doc.score) ? `<span class="mono-muted tabular">score ${escapeHtml(formatScore(doc.score))}</span>` : '';
    const snippet = doc.snippet
      ? `<p class="passage-snippet">“${highlightTerms(doc.snippet, query)}”</p>`
      : '';
    const href = memoPath(doc);
    return `<article class="passage-card" data-href="${escapeHtml(href)}">
      <h2 class="passage-title"><a href="${escapeHtml(href)}">${escapeHtml(doc.title)}</a></h2>
      <p class="passage-meta">
        <span class="tabular">${escapeHtml(doc.cmoReference)}</span>
        ${score}
      </p>
      ${snippet}
      <div class="passage-foot">
        <a class="cat-chip" href="${escapeHtml(routeHref('home', { category: doc.category || undefined }))}">${escapeHtml(categoryLabel(doc.category))}</a>
        <a href="${escapeHtml(href)}" class="open-link"><span>Open memorandum order</span>${icon('arrow_forward', 'btn-icon')}</a>
      </div>
    </article>`;
  }

  async function runSearch({ push = false, fromUrl = false } = {}) {
    if (state.controller) state.controller.abort();
    const seq = ++state.seq;
    if (!fromUrl) {
      state.q = input.value.trim();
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
      resultsEl.innerHTML = res.items.map((doc) => passageHtml(doc, state.q)).join('');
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
      state.year = '';
      state.category = '';
      yearMenu.setValue('');
      categoryMenu.setValue('');
      runSearch({ push: true });
      return;
    }
    if (event.target.closest('a, button')) return;
    const card = event.target.closest('[data-href]');
    if (card) ctx.navigate(card.dataset.href);
  });

  if (!hasQParam) syncUrl();
  else if (ctx.query.q !== state.q || (ctx.query.year || '') !== String(state.year) || (ctx.query.category || '') !== state.category) {
    syncUrl();
  }
  runSearch({ fromUrl: true });

  return () => {
    state.destroyed = true;
    yearMenu.destroy();
    categoryMenu.destroy();
    if (state.controller) state.controller.abort();
  };
}
