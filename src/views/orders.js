// Memorandum Orders master-detail browser and full-text reader.
import {
  categoryLabel,
  formatNumber,
  seriesYears,
} from '../catalog.js';
import { renderMarkdown, renderPlainText, stripLeadingHeading } from '../markdown.js';
import { routeHref } from '../router.js';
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

const EDITABLE_FIELDS = [
  { key: 'title', prop: 'title', label: 'Title' },
  { key: 'cmo_reference', prop: 'cmoReference', label: 'CMO reference' },
  { key: 'year', prop: 'year', label: 'Year' },
  { key: 'category', prop: 'category', label: 'Category' },
  { key: 'source_url', prop: 'sourceUrl', label: 'Official source URL' },
  { key: 'markdown', prop: 'markdown', label: 'Full text (Markdown)' },
];

function normalizeNewlines(value) {
  return String(value ?? '').replace(/\r\n?/g, '\n');
}

function formatDiffValue(value, maxLen = 120) {
  if (value === null || value === undefined) return '(empty)';
  const text = String(value).replace(/\s+/g, ' ').trim();
  if (!text) return '(empty)';
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

function formatCharCount(value) {
  const len = normalizeNewlines(value ?? '').length;
  return `${formatNumber(len)} ${len === 1 ? 'char' : 'chars'}`;
}

function buildEditDiffHtml(canonicalDoc, savedEdit) {
  if (!savedEdit) return '';
  const changes = savedEdit.changes || {};
  const rows = [];
  for (const field of EDITABLE_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(changes, field.key)) continue;
    if (field.key === 'markdown') {
      rows.push({
        label: field.label,
        summary: `Markdown — ${formatCharCount(canonicalDoc?.[field.prop])} → ${formatCharCount(changes[field.key])}`,
      });
    } else {
      rows.push({
        label: field.label,
        oldText: formatDiffValue(canonicalDoc?.[field.prop]),
        newText: formatDiffValue(changes[field.key]),
      });
    }
  }
  const summaryLabel = rows.length
    ? `What changed (${rows.length} ${rows.length === 1 ? 'field' : 'fields'})`
    : 'What changed';
  const reasonText =
    typeof savedEdit.reason === 'string' && savedEdit.reason.trim()
      ? formatDiffValue(savedEdit.reason, 240)
      : '';
  const reasonHtml = reasonText
    ? `<p class="document-edit-diff-reason"><strong>Reason:</strong> ${escapeHtml(reasonText)}</p>`
    : '';
  const bodyHtml = rows.length
    ? `<dl class="document-edit-diff-list">${rows
        .map((row) =>
          row.summary
            ? `<div class="document-edit-diff-row">
            <dt>${escapeHtml(row.label)}</dt>
            <dd><span class="diff-new">${escapeHtml(row.summary)}</span></dd>
          </div>`
            : `<div class="document-edit-diff-row">
            <dt>${escapeHtml(row.label)}</dt>
            <dd><span class="diff-old">${escapeHtml(row.oldText)}</span><span class="diff-arrow" aria-hidden="true">→</span><span class="diff-new">${escapeHtml(row.newText)}</span></dd>
          </div>`,
        )
        .join('')}</dl>`
    : '<p class="document-edit-diff-empty muted-sm">Full change details could not be loaded.</p>';
  return `<details class="document-edit-diff">
    <summary>${escapeHtml(summaryLabel)}</summary>
    ${reasonHtml}
    ${bodyHtml}
  </details>`;
}

function computeDocumentEditDiff(formEl, baselineDoc) {
  const form = new FormData(formEl);
  const changes = {};

  const nextTitle = String(form.get('title') ?? '').trim();
  const baseTitle = String(baselineDoc.title ?? '').trim();
  if (nextTitle !== baseTitle) {
    if (!nextTitle) return { error: 'Title cannot be blank.' };
    changes.title = nextTitle;
  }

  const nextRef = String(form.get('cmo_reference') ?? '').trim();
  const baseRef = String(baselineDoc.cmoReference ?? '').trim();
  if (nextRef !== baseRef) {
    if (!nextRef) return { error: 'CMO reference cannot be blank.' };
    changes.cmo_reference = nextRef;
  }

  const rawYear = String(form.get('year') ?? '').trim();
  const baseYear = baselineDoc.year == null ? '' : String(baselineDoc.year);
  if (rawYear !== baseYear) {
    const parsedYear = Number(rawYear);
    if (rawYear === '' || !Number.isInteger(parsedYear) || parsedYear < 1900 || parsedYear > 2200) {
      return { error: 'Enter a valid year between 1900 and 2200.' };
    }
    changes.year = parsedYear;
  }

  const nextCategory = String(form.get('category') ?? '').trim();
  const baseCategory = String(baselineDoc.category ?? '').trim();
  if (nextCategory !== baseCategory) {
    if (!nextCategory) return { error: 'Category key cannot be blank.' };
    changes.category = nextCategory;
  }

  const nextSourceUrl = String(form.get('source_url') ?? '').trim();
  const baseSourceUrl = String(baselineDoc.sourceUrl ?? '').trim();
  if (nextSourceUrl !== baseSourceUrl) {
    if (nextSourceUrl && !/^https:\/\//i.test(nextSourceUrl)) {
      return { error: 'Official source URL must start with https://.' };
    }
    changes.source_url = nextSourceUrl;
  }

  const nextMarkdown = normalizeNewlines(form.get('markdown') ?? '');
  const baseMarkdown = normalizeNewlines(baselineDoc.markdown ?? '');
  if (nextMarkdown !== baseMarkdown) {
    changes.markdown = nextMarkdown;
  }

  return { changes };
}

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

function readerHtml(doc, { bodyHtml, fulltextError, editCount = 0, canonicalDoc = null, savedEdit = null }) {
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
        <iframe
          class="reader-pdf-frame"
          src="${escapeHtml(pdfHref)}"
          title="${escapeHtml(doc.title)} — official PDF"
        ></iframe>
      </div>`
    : emptyBlock('<p>No official PDF link is available for this record.</p>');

  return `<div class="reader-panel">
    <div class="reader-head">
      <h2 class="reader-title">${escapeHtml(doc.title)}</h2>
      <p class="reader-meta-row">
        <span class="mono-muted tabular">${escapeHtml(doc.cmoReference || '—')}</span>
        <button type="button" class="cat-chip cat-chip-button" data-filter-category="${escapeHtml(doc.category || '')}">${escapeHtml(categoryLabel(doc.category))}</button>
      </p>
      <div class="reader-actions">
        <div class="reader-action-left">
          <div class="reader-action-group">
            <button type="button" class="reader-action-btn" data-cite>
              ${icon('content_copy', 'btn-icon')}<span data-copy-label>Cite CMO</span>
            </button>
            ${pdfHref ? `<a href="${escapeHtml(pdfHref)}" target="_blank" rel="noopener noreferrer" class="reader-action-btn"><span>Open PDF</span>${icon('north_east', 'btn-icon')}</a>` : ''}
          </div>
          ${editCount ? '<span class="document-edit-badge">Shared correction</span>' : ''}
        </div>
        <button type="button" class="reader-action-edit" data-open-document-editor>Edit</button>
      </div>
      ${savedEdit ? buildEditDiffHtml(canonicalDoc || doc, savedEdit) : ''}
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
        <div class="fulltext-toolbar">
          <span class="fulltext-toolbar-status" data-fulltext-status>Full OCR text</span>
          <button type="button" class="btn-outline btn-sm" data-open-document-editor data-fulltext-edit-toggle>Edit full text</button>
        </div>
        <div data-fulltext-view>
          ${body}
        </div>
        <form class="fulltext-inline-editor" data-document-edit-form hidden>
          <p class="muted-sm fulltext-inline-note">Edits apply as a shared correction across Kurso. Verify changes against the official PDF before saving.</p>
          <label class="fulltext-inline-label">
            <span>Full text (Markdown)</span>
            <textarea class="fulltext-inline-textarea" name="markdown" rows="18" spellcheck="false">${escapeHtml(doc.markdown || '')}</textarea>
          </label>
          <details class="fulltext-meta-details">
            <summary>Edit metadata fields (optional)</summary>
            <div class="document-edit-fields">
              <label>Title<input name="title" value="${escapeHtml(doc.title)}" required></label>
              <label>CMO reference<input name="cmo_reference" value="${escapeHtml(doc.cmoReference)}" required></label>
              <label>Year<input name="year" type="number" min="1900" max="2200" value="${escapeHtml(doc.year ?? '')}" required></label>
              <label>Category key<input name="category" value="${escapeHtml(doc.category)}" required></label>
              <label class="document-edit-wide">Official source URL<input name="source_url" type="url" value="${escapeHtml(doc.sourceUrl)}" placeholder="https://…"></label>
            </div>
          </details>
          <div class="fulltext-inline-bar">
            <label class="fulltext-inline-field fulltext-inline-reason">
              <span>Reason for correction</span>
              <input type="text" name="reason" required placeholder="Verified against page 1 of official PDF">
            </label>
            <label class="fulltext-inline-field fulltext-inline-password">
              <span>Editor password</span>
              <input type="password" name="password" autocomplete="current-password" required>
            </label>
          </div>
          <div class="inline-tools fulltext-inline-actions">
            <button class="btn-primary" type="submit" data-submit-document-edit>Save correction</button>
            <button class="btn-outline" type="button" data-close-document-editor>Cancel</button>
            ${editCount ? '<button class="btn-quiet" type="button" data-delete-document-edit>Remove saved correction</button>' : ''}
          </div>
          <p class="form-message" role="status" data-document-edit-message></p>
        </form>
      </div>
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
    documentEdits: new Map(),
    hydratedDocumentEdits: new Set(),
  };

  const documentEditsReady = fetch('/api/v1/document-edits')
    .then(async (response) => {
      if (!response.ok) throw new Error(`Shared record corrections returned ${response.status}.`);
      const payload = await response.json();
      for (const edit of Array.isArray(payload.data) ? payload.data : []) state.documentEdits.set(edit.id, edit);
    })
    .catch((error) => { state.documentEditsError = error.message; });

  async function fetchFullDocumentEdit(id) {
    try {
      const response = await fetch(`/api/v1/document-edits/${encodeURIComponent(id)}`);
      const payload = await response.json().catch(() => ({}));
      if (response.ok && payload?.data) return { ok: true, data: payload.data };
      return {
        ok: false,
        status: response.status,
        message: payload?.error?.message || `Request failed (${response.status}).`,
      };
    } catch (error) {
      return { ok: false, status: 0, message: error?.message || 'Network error.' };
    }
  }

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
      ...('source_url' in changes ? { sourceUrl: changes.source_url } : {}),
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
        <div class="filter-panel">
          <div class="filter-row">
            <span class="filter-label">Year</span>
            <div class="chips" data-year-chips>
              <button type="button" class="chip chip-pill${state.year ? '' : ' active'}" data-year="" aria-pressed="${state.year ? 'false' : 'true'}">All</button>
              ${yearButtons.map((y) => yearChipHtml(y, { active: String(y) === state.year })).join('')}
            </div>
          </div>
          <div class="filter-row filter-row-divider">
            <span class="filter-label">Category</span>
            <div class="chips" data-cat-chips>
              <button type="button" class="chip chip-pill${state.category ? '' : ' active'}" data-category="" aria-pressed="${state.category ? 'false' : 'true'}">All</button>
              ${categories
                .map((slug) =>
                  categoryChipHtml(slug, {
                    active: slug === state.category,
                    count: store.peekCategoryCount(slug),
                  }),
                )
                .join('')}
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="wrap orders-layout">
      <div class="orders-list-col">
        <div class="list-status">
          <div class="list-status-left">
            <span class="tabular" data-list-status>Loading…</span>
            <button type="button" class="text-link" data-clear-filters hidden>Clear filters</button>
          </div>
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
  const clearFiltersBtn = root.querySelector('[data-clear-filters]');
  const listLive = root.querySelector('[data-list-live]');
  const loadMoreBtn = root.querySelector('[data-load-more]');
  const readerEl = root.querySelector('[data-reader]');
  const searchForm = root.querySelector('.band-search-form');
  const searchInput = root.querySelector('#orders-search-input');
  const searchError = root.querySelector('[data-search-error]');
  const yearChipsEl = root.querySelector('[data-year-chips]');
  const catChipsEl = root.querySelector('[data-cat-chips]');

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
    syncChipStates(yearChipsEl, 'data-year', state.year);
    syncChipStates(catChipsEl, 'data-category', state.category);
  }

  function listCardHtml(doc) {
    const hasEdit = state.documentEdits.has(doc.id);
    const displayDoc = applyDocumentEdit(doc);
    const active = displayDoc.id === state.selectedId;
    const badges = [
      hasEdit ? '<span class="badge-corrected">Corrected</span>' : '',
      active ? '<span class="badge-reading">Reading now</span>' : '',
    ].filter(Boolean).join('');
    return `<article class="list-card${active ? ' active' : ''}" data-doc-id="${escapeHtml(displayDoc.id)}">
      <button type="button" class="list-card-button" data-doc-id="${escapeHtml(displayDoc.id)}" aria-pressed="${active}" aria-label="${escapeHtml(`${displayDoc.cmoReference} — ${displayDoc.title}`)}">
        <span class="list-card-title">${escapeHtml(displayDoc.title)}</span>
        <span class="list-card-top">
          <span class="tabular">${escapeHtml(displayDoc.cmoReference)}</span>
          ${badges ? `<span class="list-card-badges">${badges}</span>` : ''}
        </span>
      </button>
      <div class="list-card-foot">
        <button type="button" class="cat-chip cat-chip-button" data-filter-category="${escapeHtml(displayDoc.category || '')}">${escapeHtml(categoryLabel(displayDoc.category))}</button>
      </div>
    </article>`;
  }

  function updateListStatus() {
    if (clearFiltersBtn) {
      clearFiltersBtn.hidden = !(state.q || state.year || state.category);
    }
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
    const remaining = state.total !== null ? Math.max(0, state.total - state.items.length) : 0;
    const hasMore = state.mode === 'browse' && remaining > 0;
    loadMoreBtn.hidden = !hasMore;
    loadMoreBtn.disabled = state.loading;
    if (hasMore) {
      loadMoreBtn.textContent = state.loading
        ? 'Loading…'
        : `Load more (${formatNumber(remaining)} remaining)`;
    }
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
        state.items = res.items;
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
    const canonicalDoc = extras.canonicalDoc || doc;
    const initialSavedEdit = extras.savedEdit || state.documentEdits.get(doc.id) || null;
    readerEl.innerHTML = readerHtml(doc, {
      ...extras,
      editCount: initialSavedEdit ? 1 : 0,
      canonicalDoc,
      savedEdit: initialSavedEdit,
    });
    for (const citeBtn of readerEl.querySelectorAll('[data-cite]')) {
      citeBtn.addEventListener('click', () => {
        copyWithFeedback(citeBtn, citationFor(doc));
      });
    }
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

    const editForm = readerEl.querySelector('[data-document-edit-form]');
    const fulltextView = readerEl.querySelector('[data-fulltext-view]');
    const fulltextStatus = readerEl.querySelector('[data-fulltext-status]');
    const fulltextEditToggle = readerEl.querySelector('[data-fulltext-edit-toggle]');
    const submitBtn = editForm?.querySelector('[data-submit-document-edit]');
    const deleteBtn = readerEl.querySelector('[data-delete-document-edit]');
    const messageEl = editForm?.querySelector('[data-document-edit-message]');
    let baselineDoc = doc;
    let hydrateSeq = 0;
    let hydrateState = 'idle'; // 'idle' | 'loading' | 'blocked'

    function closeInlineEditor() {
      hydrateSeq += 1;
      hydrateState = 'idle';
      if (submitBtn) submitBtn.disabled = false;
      if (editForm) editForm.hidden = true;
      if (fulltextView) fulltextView.hidden = false;
      if (fulltextStatus) fulltextStatus.textContent = 'Full OCR text';
      if (fulltextEditToggle) fulltextEditToggle.textContent = 'Edit full text';
    }

    async function openInlineEditor() {
      if (!editForm) return;
      selectTab('fulltext');
      if (fulltextView) fulltextView.hidden = true;
      editForm.hidden = false;
      if (fulltextStatus) fulltextStatus.textContent = 'Editing full text';
      if (fulltextEditToggle) fulltextEditToggle.textContent = 'Cancel editing';
      editForm.elements.markdown?.focus();
      await hydrateEditor();
    }

    function setFormMessage(text, tone = 'error', { retry = null } = {}) {
      if (!messageEl) return;
      messageEl.textContent = text;
      if (text) messageEl.dataset.tone = tone;
      else delete messageEl.dataset.tone;
      if (retry && text) {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'btn-outline btn-xs';
        retryBtn.dataset.retryDocumentEdit = '';
        retryBtn.textContent = 'Retry';
        retryBtn.addEventListener('click', retry);
        messageEl.append(' ', retryBtn);
      }
    }

    function prefillEditor(targetDoc, reason = '') {
      if (!editForm) return;
      editForm.elements.title.value = targetDoc.title ?? '';
      editForm.elements.cmo_reference.value = targetDoc.cmoReference ?? '';
      editForm.elements.year.value = targetDoc.year ?? '';
      editForm.elements.category.value = targetDoc.category ?? '';
      editForm.elements.source_url.value = targetDoc.sourceUrl ?? '';
      editForm.elements.markdown.value = targetDoc.markdown ?? '';
      editForm.elements.reason.value = reason;
    }

    async function hydrateEditor() {
      const req = ++hydrateSeq;
      if (!state.documentEdits.has(doc.id)) {
        hydrateState = 'idle';
        baselineDoc = canonicalDoc;
        prefillEditor(baselineDoc, '');
        if (submitBtn) submitBtn.disabled = false;
        setFormMessage('');
        return;
      }
      hydrateState = 'loading';
      prefillEditor(baselineDoc, state.documentEdits.get(doc.id)?.reason || '');
      if (submitBtn) submitBtn.disabled = true;
      setFormMessage('Loading saved correction…', 'info');
      const result = await fetchFullDocumentEdit(doc.id);
      if (req !== hydrateSeq || state.destroyed || state.selectedId !== doc.id || !editForm?.isConnected) return;
      if (result.ok) {
        state.documentEdits.set(doc.id, result.data);
        state.hydratedDocumentEdits.add(doc.id);
        hydrateState = 'idle';
        baselineDoc = applyDocumentEdit(canonicalDoc);
        prefillEditor(baselineDoc, result.data.reason || '');
        if (submitBtn) submitBtn.disabled = false;
        setFormMessage('');
      } else if (result.status === 404) {
        state.documentEdits.delete(doc.id);
        state.hydratedDocumentEdits.delete(doc.id);
        hydrateState = 'idle';
        baselineDoc = canonicalDoc;
        prefillEditor(canonicalDoc, '');
        if (submitBtn) submitBtn.disabled = false;
        readerEl.querySelector('[data-delete-document-edit]')?.remove();
        readerEl.querySelector('.document-edit-badge')?.remove();
        readerEl.querySelector('.document-edit-diff')?.remove();
        renderList();
        setFormMessage('Saved correction was not found on the server; showing the original record.', 'info');
      } else {
        hydrateState = 'blocked';
        if (submitBtn) submitBtn.disabled = true;
        setFormMessage(
          `Could not load the saved correction (${result.message}). Saving is disabled to protect existing changes.`,
          'error',
          { retry: () => { void hydrateEditor(); } },
        );
      }
    }

    for (const openBtn of readerEl.querySelectorAll('[data-open-document-editor]')) {
      openBtn.addEventListener('click', () => {
        if (openBtn === fulltextEditToggle && editForm && !editForm.hidden) {
          closeInlineEditor();
          return;
        }
        void openInlineEditor();
      });
    }
    readerEl.querySelector('[data-close-document-editor]')?.addEventListener('click', () => {
      closeInlineEditor();
    });
    editForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (hydrateState !== 'idle' || submitBtn?.disabled) return;
      const displayedDiff = computeDocumentEditDiff(event.currentTarget, baselineDoc);
      if (displayedDiff.error) {
        setFormMessage(displayedDiff.error);
        return;
      }
      if (Object.keys(displayedDiff.changes).length === 0) {
        setFormMessage('No fields were changed. Edit at least one field before saving.');
        return;
      }
      const canonicalDiff = computeDocumentEditDiff(event.currentTarget, canonicalDoc);
      if (canonicalDiff.error) {
        setFormMessage(canonicalDiff.error);
        return;
      }
      if (Object.keys(canonicalDiff.changes).length === 0) {
        setFormMessage('All fields match the original record. Use “Remove saved correction” instead.');
        return;
      }
      const form = new FormData(event.currentTarget);
      const password = String(form.get('password') || '');
      const reason = String(form.get('reason') || '').trim();
      if (!reason) {
        setFormMessage('Enter a reason for this correction.');
        return;
      }
      if (!password) {
        setFormMessage('Enter the editor password.');
        return;
      }
      if (submitBtn) submitBtn.disabled = true;
      setFormMessage('Saving correction…', 'info');
      try {
        const response = await fetch('/api/v1/document-edits', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${password}` },
          body: JSON.stringify({ id: doc.id, changes: canonicalDiff.changes, reason }),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error?.message || `Save failed (${response.status}).`);
        state.documentEdits.set(doc.id, payload.data);
        state.hydratedDocumentEdits.add(doc.id);
        if (state.destroyed) return;
        if (state.selectedId === doc.id) {
          await loadReader(doc.id);
        } else {
          renderList();
        }
      } catch (error) {
        if (state.destroyed || !editForm?.isConnected) return;
        if (submitBtn) submitBtn.disabled = false;
        setFormMessage(error.message);
      }
    });
    deleteBtn?.addEventListener('click', async () => {
      const password = editForm?.elements.password?.value || '';
      if (!password) {
        setFormMessage('Enter the editor password to remove this correction.');
        return;
      }
      deleteBtn.disabled = true;
      setFormMessage('Removing correction…', 'info');
      try {
        const response = await fetch(`/api/v1/document-edits/${encodeURIComponent(doc.id)}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${password}` },
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok && response.status !== 404) {
          throw new Error(payload.error?.message || `Remove failed (${response.status}).`);
        }
        hydrateSeq += 1;
        state.documentEdits.delete(doc.id);
        state.hydratedDocumentEdits.delete(doc.id);
        if (state.destroyed) return;
        if (state.selectedId === doc.id) {
          await loadReader(doc.id);
        } else {
          renderList();
        }
      } catch (error) {
        if (state.destroyed || !editForm?.isConnected) return;
        deleteBtn.disabled = false;
        setFormMessage(error.message);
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
    readerEl.innerHTML = readerLoadingHtml(summary ? applyDocumentEdit(summary) : null);

    try {
      const canonicalDoc = await store.getDocument(id);
      if (seq !== state.readerSeq || state.destroyed) return;
      await documentEditsReady;
      if (seq !== state.readerSeq || state.destroyed) return;
      if (state.documentEdits.has(id) && !state.hydratedDocumentEdits.has(id)) {
        const hydrated = await fetchFullDocumentEdit(id);
        if (seq !== state.readerSeq || state.destroyed) return;
        if (hydrated.ok) {
          state.documentEdits.set(id, hydrated.data);
          state.hydratedDocumentEdits.add(id);
        } else if (hydrated.status === 404) {
          state.documentEdits.delete(id);
          state.hydratedDocumentEdits.delete(id);
          renderList();
        }
      }
      const savedEdit = state.documentEdits.get(id) || null;
      const hasMarkdownOverride = Boolean(
        savedEdit?.changes && Object.prototype.hasOwnProperty.call(savedEdit.changes, 'markdown'),
      );
      const currentDoc = applyDocumentEdit(canonicalDoc);
      const markdown = stripLeadingHeading(currentDoc.markdown);
      let bodyHtml = markdown.trim() ? renderMarkdown(markdown) : '';
      let fulltextError = null;
      if (!bodyHtml && !hasMarkdownOverride) {
        try {
          const fulltext = await api.getFulltext(currentDoc);
          if (seq !== state.readerSeq || state.destroyed) return;
          bodyHtml = fulltext.text.trim() ? renderPlainText(fulltext.text) : '';
        } catch (err) {
          if (seq !== state.readerSeq || state.destroyed) return;
          fulltextError = errorMessage(err);
        }
      }
      renderReader(currentDoc, { bodyHtml, fulltextError, canonicalDoc, savedEdit });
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
    state.year = !value || state.year === value ? '' : value;
    applyFilters();
  });

  catChipsEl.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-category]');
    if (!chip) return;
    const value = chip.dataset.category;
    state.category = !value || state.category === value ? '' : value;
    applyFilters();
  });

  clearFiltersBtn?.addEventListener('click', () => {
    state.q = '';
    state.year = '';
    state.category = '';
    searchInput.value = '';
    searchError.hidden = true;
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
  };
}
