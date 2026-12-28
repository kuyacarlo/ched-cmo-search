// Memorandum Orders master-detail browser and full-text reader.
import {
  categoryLabel,
  formatNumber,
  seriesYears,
} from '../catalog.js';
import { renderMarkdown, renderPlainText, stripLeadingHeading } from '../markdown.js';
import { routeHref } from '../router.js';
import { observeAutoload } from '../autoload.js';
import {
  copyWithFeedback,
  emptyBlock,
  errorBlock,
  errorMessage,
  escapeHtml,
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
    <h2 class="headline-sm">Select a memorandum order</h2>
  </div>`;
}

function readerLoadingHtml(summary) {
  const head = summary
    ? `<div class="reader-head">
        <h2 class="reader-title">${escapeHtml(summary.title)}</h2>
        <p class="reader-head-meta tabular">${escapeHtml(summary.cmoReference)} · ${escapeHtml(categoryLabel(summary.category))}</p>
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

function readerHtml(doc, { bodyHtml, fulltextError, editCount = 0 }) {
  const pdfHref = doc.pdfHref;
  let body;
  if (bodyHtml) {
    body = `<div class="markdown">${bodyHtml}</div>`;
  } else if (fulltextError) {
    body = errorBlock(`Full text could not be loaded: ${fulltextError}`, { retry: false });
  } else {
    body = emptyBlock('<p>No full text is available for this record. Open the official PDF tab.</p>');
  }
  const defaultTab = pdfHref ? 'pdf' : 'fulltext';
  const pdfPanel = pdfHref
    ? `<div class="reader-pdf">
        <div class="reader-pdf-bar">
          <span class="muted-sm">${escapeHtml(doc.cmoReference || 'Official PDF')}</span>
          <a href="${escapeHtml(pdfHref)}" target="_blank" rel="noopener noreferrer" class="text-link-strong">Open PDF in new tab ↗</a>
        </div>
        <iframe
          class="reader-pdf-frame"
          src="${escapeHtml(pdfHref)}"
          title="${escapeHtml(doc.title)} — official PDF"
        ></iframe>
      </div>`
    : emptyBlock('<p>No official PDF link is available for this record.</p>');

  return `<div class="reader-panel">
    <div class="reader-head">
      <p class="reader-kicker">
        <span class="mono-muted tabular">${escapeHtml(doc.cmoReference || '—')}</span>
        <button type="button" class="cat-chip cat-chip-button" data-filter-category="${escapeHtml(doc.category || '')}">${escapeHtml(categoryLabel(doc.category))}</button>
      </p>
      <h2 class="reader-title">${escapeHtml(doc.title)}</h2>
      <div class="reader-actions">
        <button type="button" class="btn-outline btn-sm" data-cite>
          ${icon('content_copy', 'btn-icon')}<span data-copy-label>Cite CMO</span>
        </button>
        <button type="button" class="btn-outline btn-sm" data-open-document-editor>Edit this CMO</button>
        ${editCount ? '<span class="document-edit-badge">Shared correction</span>' : ''}
      </div>
    </div>
    <div class="reader-tabs" role="tablist" aria-label="Document view">
      <button type="button" class="reader-tab${defaultTab === 'pdf' ? ' active' : ''}" role="tab" id="reader-tab-pdf" aria-selected="${defaultTab === 'pdf'}" aria-controls="reader-panel-pdf" data-reader-tab="pdf"${pdfHref ? '' : ' disabled'}>Official PDF</button>
      <button type="button" class="reader-tab${defaultTab === 'fulltext' ? ' active' : ''}" role="tab" id="reader-tab-fulltext" aria-selected="${defaultTab === 'fulltext'}" aria-controls="reader-panel-fulltext" data-reader-tab="fulltext">Full text</button>
    </div>
    <div class="reader-tab-panel" id="reader-panel-pdf" role="tabpanel" aria-labelledby="reader-tab-pdf" data-reader-panel="pdf"${defaultTab === 'pdf' ? '' : ' hidden'}>
      ${pdfPanel}
    </div>
    <div class="reader-tab-panel" id="reader-panel-fulltext" role="tabpanel" aria-labelledby="reader-tab-fulltext" data-reader-panel="fulltext"${defaultTab === 'fulltext' ? '' : ' hidden'}>
      <div class="reader-body">
        ${body}
      </div>
    </div>
    <section class="document-editor" data-document-editor hidden>
      <div class="document-editor-head"><div><p class="eyebrow">Shared record correction</p><h3>Edit this memorandum order</h3></div><button class="btn-quiet" type="button" data-close-document-editor>Close</button></div>
      <p class="muted-sm">Changes appear to everyone using Kurso. Check the official PDF, enter only the corrections, and explain the source or reason.</p>
      <form data-document-edit-form>
        <div class="document-edit-fields">
          <label>Title<input name="title" value="${escapeHtml(doc.title)}" required></label>
          <label>CMO reference<input name="cmo_reference" value="${escapeHtml(doc.cmoReference)}" required></label>
          <label>Year<input name="year" type="number" min="1900" max="2200" value="${escapeHtml(doc.year ?? '')}" required></label>
          <label>Category key<input name="category" value="${escapeHtml(doc.category)}" required></label>
          <label class="document-edit-wide">Official source URL<input name="source_url" type="url" value="${escapeHtml(doc.sourceUrl)}" placeholder="https://…"></label>
          <label class="document-edit-wide">Full text (Markdown)<textarea name="markdown" rows="14" spellcheck="false">${escapeHtml(doc.markdown || '')}</textarea></label>
        </div>
        <label class="correction-reason">Why should this record change?<textarea name="reason" required placeholder="For example: title verified against the first page of the official CMO PDF."></textarea></label>
        <label class="correction-password">Editor password<input type="password" name="password" autocomplete="current-password" required></label>
        <div class="inline-tools"><button class="btn-primary" type="submit">Save CMO correction</button>${editCount ? '<button class="btn-quiet" type="button" data-delete-document-edit>Remove saved correction</button>' : ''}</div>
        <p class="form-message" role="status" data-document-edit-message></p>
      </form>
    </section>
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
    documentEdits: new Map(),
  };

  const documentEditsReady = fetch('/api/v1/document-edits')
    .then(async (response) => {
      if (!response.ok) throw new Error(`Shared record corrections returned ${response.status}.`);
      const payload = await response.json();
      for (const edit of Array.isArray(payload.data) ? payload.data : []) state.documentEdits.set(edit.id, edit);
    })
    .catch((error) => { state.documentEditsError = error.message; });

  function applyDocumentEdit(doc) {
    const edit = state.documentEdits.get(doc.id);
    if (!edit) return doc;
    const changes = edit.changes || {};
    return {
      ...doc,
      ...('title' in changes ? { title: changes.title } : {}),
      ...('cmo_reference' in changes ? { cmoReference: changes.cmo_reference } : {}),
      ...('year' in changes ? { year: changes.year } : {}),
      ...('category' in changes ? { category: changes.category } : {}),
      ...('source_url' in changes ? { sourceUrl: changes.source_url, pdfHref: changes.source_url, pdfAbsoluteUrl: changes.source_url } : {}),
      ...('markdown' in changes ? { markdown: changes.markdown } : {}),
    };
  }

  let yearButtons = [...notableYears];
  if (state.year && !yearButtons.includes(Number(state.year))) {
    yearButtons = [...yearButtons, Number(state.year)].sort((a, b) => a - b);
  }

  root.innerHTML = `
    <section class="page-band">
      <div class="wrap band-inner">
        <div class="band-top">
          <div class="band-title">
            <h1 class="display-sm">Memorandum Orders &amp; Full-Text Reader</h1>
            <p class="band-meta">${escapeHtml(formatNumber(discovery?.records ?? null))} records</p>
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
          <span class="filter-label">Year</span>
          <button type="button" class="chip chip-rounded${state.year ? '' : ' active'}" data-year="" aria-pressed="${state.year ? 'false' : 'true'}">All</button>
          <div class="chips" data-year-chips>
            ${yearButtons.map((y) => yearChipHtml(y, { active: String(y) === state.year })).join('')}
          </div>
          <span class="filter-divider" aria-hidden="true">|</span>
          <span class="filter-label">Category</span>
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

  const autoload = observeAutoload(loadMoreBtn, {
    canLoad: () =>
      !state.destroyed &&
      !state.loading &&
      !state.error &&
      state.mode === 'browse' &&
      state.total !== null &&
      state.items.length < state.total,
    onLoad: () => loadList(),
  });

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
    doc = applyDocumentEdit(doc);
    const active = doc.id === state.selectedId;
    const badge = active ? '<span class="badge-reading">Reading now</span>' : '';
    return `<article class="list-card${active ? ' active' : ''}" data-doc-id="${escapeHtml(doc.id)}">
      <button type="button" class="list-card-button" data-doc-id="${escapeHtml(doc.id)}" aria-pressed="${active}" aria-label="${escapeHtml(`${doc.cmoReference} — ${doc.title}`)}">
        <span class="list-card-top">
          <span class="tabular">${escapeHtml(doc.cmoReference)}</span>
          ${badge}
        </span>
        <span class="list-card-title">${escapeHtml(doc.title)}</span>
      </button>
      <div class="list-card-foot">
        <button type="button" class="cat-chip cat-chip-button" data-filter-category="${escapeHtml(doc.category || '')}">${escapeHtml(categoryLabel(doc.category))}</button>
      </div>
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
    autoload.recheck();
  }

  async function loadList({ reset = false, autoSelect = false } = {}) {
    await documentEditsReady;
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
        state.items = res.items.map(applyDocumentEdit);
        state.total = res.items.length;
        state.searchMeta = res.meta;
      } else {
        const res = await store.listDocuments({
          ...filters,
          limit: PAGE_SIZE,
          offset: reset ? 0 : state.items.length,
        });
        if (requestId !== state.requestId || state.destroyed) return;
        state.mode = 'browse';
        state.items = reset ? res.items.map(applyDocumentEdit) : [...state.items, ...res.items.map(applyDocumentEdit)];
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
    const savedEdit = state.documentEdits.get(doc.id);
    readerEl.innerHTML = readerHtml(doc, { ...extras, editCount: savedEdit ? 1 : 0 });
    const citeBtn = readerEl.querySelector('[data-cite]');
    citeBtn?.addEventListener('click', () => {
      copyWithFeedback(citeBtn, citationFor(doc));
    });
    const categoryBtn = readerEl.querySelector('[data-filter-category]');
    categoryBtn?.addEventListener('click', () => {
      filterByCategory(categoryBtn.dataset.filterCategory);
    });

    const tabs = [...readerEl.querySelectorAll('[data-reader-tab]')];
    const panels = [...readerEl.querySelectorAll('[data-reader-panel]')];

    function selectTab(name) {
      for (const tab of tabs) {
        const active = tab.dataset.readerTab === name;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
      }
      for (const panel of panels) {
        panel.hidden = panel.dataset.readerPanel !== name;
      }
    }

    for (const tab of tabs) {
      tab.addEventListener('click', () => {
        if (!tab.disabled) selectTab(tab.dataset.readerTab);
      });
    }

    const editor = readerEl.querySelector('[data-document-editor]');
    const openEditor = readerEl.querySelector('[data-open-document-editor]');
    openEditor?.addEventListener('click', () => {
      editor.hidden = false;
      editor.querySelector('[name="reason"]').value = savedEdit?.reason || '';
      editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    readerEl.querySelector('[data-close-document-editor]')?.addEventListener('click', () => { editor.hidden = true; });
    readerEl.querySelector('[data-document-edit-form]')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const message = editor.querySelector('[data-document-edit-message]');
      const year = Number(form.get('year'));
      const changes = {
        title: String(form.get('title') || '').trim(),
        cmo_reference: String(form.get('cmo_reference') || '').trim(),
        year,
        category: String(form.get('category') || '').trim(),
        source_url: String(form.get('source_url') || '').trim(),
        markdown: String(form.get('markdown') || ''),
      };
      const password = String(form.get('password') || '');
      const reason = String(form.get('reason') || '').trim();
      if (!Number.isInteger(year) || !password || !reason) {
        message.textContent = 'Enter a valid year, the editor password, and a reason.';
        return;
      }
      try {
        const response = await fetch('/api/v1/document-edits', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${password}` },
          body: JSON.stringify({ id: doc.id, changes, reason }),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error?.message || `Save failed (${response.status}).`);
        state.documentEdits.set(doc.id, payload.data);
        await loadReader(doc.id);
      } catch (error) {
        message.textContent = error.message;
      }
    });
    readerEl.querySelector('[data-delete-document-edit]')?.addEventListener('click', async () => {
      const password = editor.querySelector('[name="password"]')?.value || '';
      const message = editor.querySelector('[data-document-edit-message]');
      if (!password) { message.textContent = 'Enter the editor password to remove this correction.'; return; }
      try {
        const response = await fetch(`/api/v1/document-edits/${encodeURIComponent(doc.id)}`, {
          method: 'DELETE', headers: { authorization: `Bearer ${password}` },
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error?.message || `Remove failed (${response.status}).`);
        state.documentEdits.delete(doc.id);
        await loadReader(doc.id);
      } catch (error) {
        message.textContent = error.message;
      }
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
      await documentEditsReady;
      if (seq !== state.readerSeq || state.destroyed) return;
      const currentDoc = applyDocumentEdit(doc);
      const markdown = stripLeadingHeading(currentDoc.markdown);
      let bodyHtml = markdown.trim() ? renderMarkdown(markdown) : '';
      let fulltextError = null;
      if (!bodyHtml) {
        try {
            const fulltext = await api.getFulltext(currentDoc);
          if (seq !== state.readerSeq || state.destroyed) return;
          bodyHtml = fulltext.text.trim() ? renderPlainText(fulltext.text) : '';
        } catch (err) {
          if (seq !== state.readerSeq || state.destroyed) return;
          fulltextError = errorMessage(err);
        }
      }
      renderReader(currentDoc, { bodyHtml, fulltextError });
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

  function filterByCategory(slug) {
    state.category = sanitizeCategory(slug, categories);
    state.selectedId = '';
    searchError.hidden = true;
    readerEl.innerHTML = readerEmptyHtml();
    updateReaderMode();
    applyFilters();
    if (compactViewport.matches) scrollToColumn(listColEl);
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
    const categoryBtn = event.target.closest('[data-filter-category]');
    if (categoryBtn) {
      filterByCategory(categoryBtn.dataset.filterCategory);
      return;
    }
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
    autoload.stop();
  };
}
