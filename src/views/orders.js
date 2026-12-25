// Memorandum Orders master-detail browser and full-text reader.
import {
  categoryLabel,
  formatChars,
  formatNumber,
  seriesYears,
} from '../catalog.js';
import { renderMarkdown, renderPlainText } from '../markdown.js';
import { routeHref } from '../router.js';
import {
  copyWithFeedback,
  emptyBlock,
  errorBlock,
  errorMessage,
  escapeHtml,
  hostLabel,
  icon,
  loadingBlock,
} from '../ui.js';
import {
  categoryChipHtml,
  featuredYears,
  resolveCategories,
  sanitizeCategory,
  sanitizeYear,
  syncChipStates,
  yearChipHtml,
} from './shared.js';

const PAGE_SIZE = 20;

function citationFor(doc) {
  const title = String(doc.title || '').replace(/[.\s]+$/, '');
  const ref = String(doc.cmoReference || '').replace(/[.\s]+$/, '');
  const base = `Commission on Higher Education (CHED). ${title}. ${ref}. ${doc.year || ''}.`.replace(/\s+/g, ' ');
  return doc.pdfAbsoluteUrl ? `${base} ${doc.pdfAbsoluteUrl}` : base;
}

function readerEmptyHtml() {
  return `<div class="reader-panel reader-placeholder">
    ${icon('description', 'reader-placeholder-icon')}
    <h2 class="headline-sm">Select a memorandum order</h2>
    <p class="muted-sm">Pick a record from the list to read its full OCR text, metadata, citation, and official PDF link.</p>
  </div>`;
}

function readerLoadingHtml(summary) {
  const head = summary
    ? `<div class="reader-head">
        <div class="reader-top">
          <div class="reader-chips">
            <span class="ref-chip-blue tabular">${escapeHtml(summary.cmoReference)}</span>
            <span class="cat-chip">${escapeHtml(categoryLabel(summary.category))}</span>
          </div>
        </div>
        <h2 class="reader-title">${escapeHtml(summary.title)}</h2>
      </div>`
    : '';
  return `<div class="reader-panel">${head}<div class="reader-body">${loadingBlock('Loading full text…')}</div></div>`;
}

function readerErrorHtml(err, id) {
  const status = err?.status === 404;
  const message = status
    ? 'We could not find that memorandum order. It may have been removed from the index.'
    : errorMessage(err);
  return `<div class="reader-panel reader-placeholder">
    ${errorBlock(message, { retry: true })}
    <p class="muted-sm mono-sm">Record ID: ${escapeHtml(id)}</p>
  </div>`;
}

function readerHtml(doc, { bodyHtml, fulltextError }) {
  const pdfHref = doc.pdfHref;
  const pdfCta = pdfHref
    ? `<a href="${escapeHtml(pdfHref)}" target="_blank" rel="noopener noreferrer" class="btn-primary btn-sm" data-pdf>
         <span>Official PDF</span>${icon('north_east', 'btn-icon')}
       </a>`
    : '<span class="btn-outline btn-sm muted" aria-disabled="true">No PDF link</span>';
  const sourceHref = doc.sourceUrl || pdfHref;
  const sourceLabel = hostLabel(doc.sourceUrl) || 'source';
  const chars = formatChars(doc.textLength);
  let body;
  if (bodyHtml) {
    body = `<div class="markdown">${bodyHtml}</div>`;
  } else if (fulltextError) {
    body = errorBlock(`Full text could not be loaded: ${fulltextError}`, { retry: false });
  } else {
    body = emptyBlock('<p>No full text is available for this record. Open the official PDF from the button above.</p>');
  }

  return `<div class="reader-panel">
    <div class="reader-head">
      <div class="reader-top">
        <div class="reader-chips">
          <span class="ref-chip-blue tabular">${escapeHtml(doc.cmoReference)}</span>
          <span class="cat-chip">${escapeHtml(categoryLabel(doc.category))}</span>
        </div>
        <div class="reader-actions">
          <button type="button" class="btn-outline btn-sm" data-cite>
            ${icon('content_copy', 'btn-icon')}<span data-copy-label>Cite CMO</span>
          </button>
          ${pdfCta}
        </div>
      </div>
      <h2 class="reader-title">${escapeHtml(doc.title)}</h2>
      <dl class="reader-meta">
        <div class="reader-meta-cell">
          <dt>REFERENCE</dt>
          <dd class="tabular">${escapeHtml(doc.cmoReference || '—')}</dd>
        </div>
        <div class="reader-meta-cell">
          <dt>ISSUING BODY</dt>
          <dd>Commission on Higher Education</dd>
        </div>
        <div class="reader-meta-cell">
          <dt>OCR COVERAGE</dt>
          <dd class="tabular">${escapeHtml(chars || '—')}</dd>
        </div>
        <div class="reader-meta-cell">
          <dt>SOURCE</dt>
          <dd>${
            sourceHref
              ? `<a href="${escapeHtml(sourceHref)}" target="_blank" rel="noopener noreferrer" class="source-link">${escapeHtml(sourceLabel)}</a>`
              : '—'
          }</dd>
        </div>
      </dl>
    </div>
    <div class="reader-body">
      <div class="ocr-notice">
        <span>Full-text OCR extracted from the official CHED Memorandum Order PDF. Verify consequential claims against the source PDF.</span>
        <span class="mono-strong">${escapeHtml(chars || 'OCR text')}</span>
      </div>
      ${body}
      ${doc.notice ? `<p class="doc-notice">${escapeHtml(doc.notice)}</p>` : ''}
    </div>
  </div>`;
}

export function mountOrders(root, ctx) {
  const { api, store, discovery } = ctx;
  const categories = resolveCategories(discovery);
  const years = discovery?.years || null;
  const yearList = years ? seriesYears(years) : [];
  const notableYears = featuredYears(years);

  const state = {
    q: (ctx.query.q || '').trim(),
    year: sanitizeYear(ctx.query.year, years),
    category: sanitizeCategory(ctx.query.category, categories),
    selectedId: ctx.params.id || ctx.query.id || '',
    mode: 'browse',
    items: [],
    total: null,
    searchMeta: null,
    loading: false,
    error: null,
    requestId: 0,
    readerSeq: 0,
    destroyed: false,
    autoSelected: false,
  };

  let yearButtons = [...notableYears];
  if (state.year && !yearButtons.includes(Number(state.year))) {
    yearButtons = [...yearButtons, Number(state.year)].sort((a, b) => a - b);
  }

  root.innerHTML = `
    <section class="page-band">
      <div class="wrap band-inner">
        <div class="band-top">
          <div class="band-title">
            <span class="eyebrow">LEGAL LIBRARY · ${escapeHtml(formatNumber(discovery?.records ?? null))} RECORDS</span>
            <h1 class="display-sm">Memorandum Orders &amp; Full-Text Reader</h1>
          </div>
          <form class="band-search-form" role="search" novalidate>
            <div class="search-field">
              ${icon('search', 'input-icon')}
              <label class="sr-only" for="orders-search-input">Search memorandum orders</label>
              <input id="orders-search-input" type="search" autocomplete="off" value="${escapeHtml(state.q)}" placeholder='Filter by CMO number, "teacher education", or keyword...' />
              <button type="submit" class="btn-primary btn-sm">Search</button>
            </div>
            <p class="form-error" data-search-error role="alert" hidden></p>
          </form>
        </div>
        <div class="filter-chips-row">
          <span class="filter-label">YEAR</span>
          <button type="button" class="chip chip-rounded${state.year ? '' : ' active'}" data-year="" aria-pressed="${state.year ? 'false' : 'true'}">All</button>
          <div class="chips" data-year-chips>
            ${yearButtons.map((y) => yearChipHtml(y, { active: String(y) === state.year })).join('')}
          </div>
          <span class="filter-divider" aria-hidden="true">|</span>
          <span class="filter-label">CATEGORY</span>
          <div class="chips" data-cat-chips>
            ${categories
              .map((slug) =>
                categoryChipHtml(slug, {
                  pill: true,
                  active: slug === state.category,
                  count: store.peekCategoryCount(slug),
                }),
              )
              .join('')}
          </div>
        </div>
      </div>
    </section>

    <section class="wrap orders-layout">
      <div class="orders-list-col">
        <div class="list-status">
          <span class="tabular" data-list-status>Loading…</span>
          <span>Sort: Newest first</span>
        </div>
        <p class="sr-only" role="status" aria-live="polite" data-list-live></p>
        <div class="doc-list" data-list></div>
        <div class="load-more-wrap">
          <button type="button" class="btn-pill" data-load-more hidden>Load more</button>
        </div>
      </div>
      <div class="orders-reader-col">
        <button type="button" class="btn-outline btn-sm reader-back" data-reader-back hidden>
          ${icon('arrow_back', 'btn-icon')}<span>All memorandum orders</span>
        </button>
        <div data-reader>${readerEmptyHtml()}</div>
      </div>
    </section>
  `;

  const layoutEl = root.querySelector('.orders-layout');
  const listColEl = root.querySelector('.orders-list-col');
  const readerColEl = root.querySelector('.orders-reader-col');
  const readerBackBtn = root.querySelector('[data-reader-back]');
  const compactViewport = window.matchMedia('(max-width: 63.999rem)');
  const listEl = root.querySelector('[data-list]');
  const listStatusEl = root.querySelector('[data-list-status]');
  const listLive = root.querySelector('[data-list-live]');
  const loadMoreBtn = root.querySelector('[data-load-more]');
  const readerEl = root.querySelector('[data-reader]');
  const searchForm = root.querySelector('.band-search-form');
  const searchInput = root.querySelector('#orders-search-input');
  const searchError = root.querySelector('[data-search-error]');
  const yearChipsEl = root.querySelector('[data-year-chips]');
  const catChipsEl = root.querySelector('[data-cat-chips]');
  const allYearBtn = root.querySelector('[data-year=""]');

  // Canonicalize the /cmo/:id alias into /memorandum-orders?id=...
  if (ctx.params.id) {
    ctx.replaceUrl(routeHref('orders', {
      q: state.q || undefined,
      year: state.year || undefined,
      category: state.category || undefined,
      id: state.selectedId || undefined,
    }));
  }

  function syncUrl() {
    ctx.replaceUrl(
      routeHref('orders', {
        q: state.q || undefined,
        year: state.year || undefined,
        category: state.category || undefined,
        id: state.selectedId || undefined,
      }),
    );
  }

  function scrollToColumn(el) {
    if (!compactViewport.matches || !el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - 72;
    window.scrollTo({ top: Math.max(0, top) });
  }

  function updateReaderMode({ scroll = false } = {}) {
    const reading = Boolean(state.selectedId);
    layoutEl.classList.toggle('is-reading', reading);
    readerBackBtn.hidden = !reading;
    if (reading && scroll) requestAnimationFrame(() => scrollToColumn(readerColEl));
  }

  function syncYearChipStates() {
    allYearBtn.classList.toggle('active', !state.year);
    allYearBtn.setAttribute('aria-pressed', String(!state.year));
    syncChipStates(yearChipsEl, 'data-year', state.year);
    syncChipStates(catChipsEl, 'data-category', state.category);
  }

  function listCardHtml(doc) {
    const active = doc.id === state.selectedId;
    const badge = active
      ? '<span class="badge-reading">Reading now</span>'
      : '<span class="badge-muted mono-muted">OCR · PDF</span>';
    return `<article class="list-card${active ? ' active' : ''}">
      <button type="button" class="list-card-button" data-doc-id="${escapeHtml(doc.id)}" aria-pressed="${active}" aria-label="${escapeHtml(`${doc.cmoReference} — ${doc.title}`)}">
        <span class="list-card-top">
          <span class="ref-chip tabular">${escapeHtml(doc.cmoReference)}</span>
          <span class="mono-muted tabular">${escapeHtml(doc.year ?? '')}</span>
        </span>
        <span class="list-card-title">${escapeHtml(doc.title)}</span>
        <span class="list-card-foot">
          <span class="list-card-cat">${escapeHtml(categoryLabel(doc.category))}</span>
          ${badge}
        </span>
      </button>
    </article>`;
  }

  function updateListStatus() {
    if (state.error) {
      listStatusEl.textContent = 'List unavailable';
      return;
    }
    if (state.total === null) {
      listStatusEl.textContent = 'Loading…';
      return;
    }
    if (state.mode === 'search') {
      const matching = state.searchMeta?.matching === 'any' ? ' · partial word match' : '';
      listStatusEl.textContent = `Showing ${formatNumber(state.items.length)} result${state.items.length === 1 ? '' : 's'}${matching} · search capped at 10`;
    } else {
      listStatusEl.textContent = `Showing ${formatNumber(state.items.length)} of ${formatNumber(state.total)} memorandum orders`;
    }
  }

  function renderList() {
    updateListStatus();
    if (state.error) {
      listEl.innerHTML = errorBlock(errorMessage(state.error), { retry: true });
      loadMoreBtn.hidden = true;
      return;
    }
    if (state.loading && state.items.length === 0) {
      listEl.innerHTML = loadingBlock('Loading memorandum orders…');
      loadMoreBtn.hidden = true;
      return;
    }
    if (state.items.length === 0) {
      listEl.innerHTML = emptyBlock(
        `<p>No memorandum orders match those filters${state.q ? ` for “${escapeHtml(state.q)}”` : ''}.</p>
         <button type="button" class="btn-outline btn-xs" data-clear-empty>Clear filters</button>`,
      );
      loadMoreBtn.hidden = true;
      return;
    }
    listEl.innerHTML = state.items.map(listCardHtml).join('');
    const hasMore = state.mode === 'browse' && state.total !== null && state.items.length < state.total;
    loadMoreBtn.hidden = !hasMore;
    loadMoreBtn.disabled = state.loading;
  }

  async function loadList({ reset = false, autoSelect = false } = {}) {
    if (reset) {
      state.items = [];
      state.total = null;
      state.searchMeta = null;
    }
    const requestId = ++state.requestId;
    state.loading = true;
    state.error = null;
    renderList();
    if (reset && state.items.length === 0) listEl.innerHTML = loadingBlock('Loading memorandum orders…');

    const q = state.q;
    const filters = {
      year: state.year || undefined,
      category: state.category || undefined,
    };

    try {
      if (q) {
        const res = await api.search({ q, ...filters, limit: 10 });
        if (requestId !== state.requestId || state.destroyed) return;
        state.mode = 'search';
        state.items = res.items;
        state.total = res.items.length;
        state.searchMeta = res.meta;
      } else {
        const res = await api.listDocuments({
          ...filters,
          limit: PAGE_SIZE,
          offset: reset ? 0 : state.items.length,
        });
        if (requestId !== state.requestId || state.destroyed) return;
        state.mode = 'browse';
        state.items = reset ? res.items : [...state.items, ...res.items];
        state.total = res.meta.total;
        state.searchMeta = null;
      }
      state.loading = false;
      renderList();
      listLive.textContent = `Showing ${state.items.length} of ${state.total} records.`;

      if (autoSelect && !state.autoSelected) {
        state.autoSelected = true;
        if (!state.selectedId && state.items.length > 0) {
          loadReader(state.items[0].id);
          return;
        }
      }
      if (state.selectedId) renderList();
    } catch (err) {
      if (requestId !== state.requestId || state.destroyed) return;
      state.loading = false;
      state.error = err;
      renderList();
    }
  }

  function renderReader(doc, extras) {
    readerEl.innerHTML = readerHtml(doc, extras);
    const citeBtn = readerEl.querySelector('[data-cite]');
    citeBtn?.addEventListener('click', () => {
      copyWithFeedback(citeBtn, citationFor(doc));
    });
  }

  async function loadReader(id, { scroll = false } = {}) {
    const seq = ++state.readerSeq;
    state.selectedId = id;
    syncUrl();
    renderList();
    updateReaderMode({ scroll });

    const summary = state.items.find((item) => item.id === id) || null;
    readerEl.innerHTML = readerLoadingHtml(summary);

    try {
      const doc = await store.getDocument(id);
      if (seq !== state.readerSeq || state.destroyed) return;
      let bodyHtml = doc.markdown.trim() ? renderMarkdown(doc.markdown) : '';
      let fulltextError = null;
      if (!bodyHtml) {
        try {
          const fulltext = await api.getFulltext(doc);
          if (seq !== state.readerSeq || state.destroyed) return;
          bodyHtml = fulltext.text.trim() ? renderPlainText(fulltext.text) : '';
        } catch (err) {
          if (seq !== state.readerSeq || state.destroyed) return;
          fulltextError = errorMessage(err);
        }
      }
      renderReader(doc, { bodyHtml, fulltextError });
    } catch (err) {
      if (seq !== state.readerSeq || state.destroyed) return;
      readerEl.innerHTML = readerErrorHtml(err, id);
      const retry = readerEl.querySelector('[data-retry]');
      retry?.addEventListener('click', () => loadReader(id));
    }
  }

  function applyFilters() {
    syncYearChipStates();
    syncUrl();
    loadList({ reset: true });
  }

  // Category counts (shared cache).
  for (const slug of categories) {
    if (store.peekCategoryCount(slug) !== null) continue;
    store
      .loadCategoryCount(slug)
      .then((total) => {
        if (state.destroyed) return;
        const chip = catChipsEl.querySelector(`[data-category="${CSS.escape(slug)}"] .chip-count`);
        if (chip) chip.textContent = ` (${formatNumber(total)})`;
      })
      .catch(() => {
        if (state.destroyed) return;
        const chip = catChipsEl.querySelector(`[data-category="${CSS.escape(slug)}"] .chip-count`);
        if (chip) chip.textContent = '';
      });
  }

  yearChipsEl.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-year]');
    if (!chip) return;
    const value = chip.dataset.year;
    state.year = state.year === value ? '' : value;
    applyFilters();
  });

  allYearBtn.addEventListener('click', () => {
    state.year = '';
    applyFilters();
  });

  catChipsEl.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-category]');
    if (!chip) return;
    const value = chip.dataset.category;
    state.category = state.category === value ? '' : value;
    applyFilters();
  });

  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = searchInput.value.trim();
    searchError.hidden = true;
    if (value && value.length < 2) {
      searchError.textContent = 'Enter at least 2 characters to search.';
      searchError.hidden = false;
      searchInput.focus();
      return;
    }
    state.q = value;
    applyFilters();
  });

  loadMoreBtn.addEventListener('click', () => {
    if (!state.loading) loadList();
  });

  function clearFilters() {
    state.q = '';
    state.year = '';
    state.category = '';
    searchInput.value = '';
    applyFilters();
  }

  readerBackBtn.addEventListener('click', () => {
    state.selectedId = '';
    state.autoSelected = true;
    syncUrl();
    renderList();
    updateReaderMode();
    scrollToColumn(listColEl);
  });

  listEl.addEventListener('click', (event) => {
    const card = event.target.closest('[data-doc-id]');
    if (card) {
      loadReader(card.dataset.docId, { scroll: true });
      return;
    }
    if (event.target.closest('[data-retry]')) {
      loadList({ reset: state.items.length === 0 });
      return;
    }
    if (event.target.closest('[data-clear-empty]')) clearFilters();
  });

  syncYearChipStates();
  updateReaderMode();
  loadList({ reset: true, autoSelect: !compactViewport.matches });
  if (state.selectedId) loadReader(state.selectedId);

  return () => {
    state.destroyed = true;
  };
}
