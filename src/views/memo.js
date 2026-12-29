// Dedicated memorandum order page: reader, tabs, citation, and source links.
import { categoryLabel, memoPath } from '../catalog.js';
import { renderMarkdown, renderPlainText, stripLeadingHeaderBlock, stripLeadingHeading } from '../markdown.js';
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

function citationFor(doc) {
  const title = String(doc.title || '').replace(/[.\s]+$/, '');
  const ref = String(doc.cmoReference || '').replace(/[.\s]+$/, '');
  const base = `Commission on Higher Education (CHED). ${title}. ${ref}. ${doc.year || ''}.`.replace(/\s+/g, ' ');
  return doc.pdfAbsoluteUrl ? `${base} ${doc.pdfAbsoluteUrl}` : base;
}

function readerLoadingHtml() {
  return `<div class="reader-panel"><div class="reader-body">${loadingBlock('Loading full text…')}</div></div>`;
}

function readerErrorHtml(err, ref) {
  const status = err?.status === 404;
  const message = status
    ? 'We could not find that memorandum order. It may have been removed from the index.'
    : errorMessage(err);
  return `<div class="reader-panel reader-placeholder">
    ${errorBlock(message, { retry: true })}
    ${ref ? `<p class="muted-sm mono-sm">Record: ${escapeHtml(ref)}</p>` : ''}
  </div>`;
}

function readerNotFoundHtml(year, slug) {
  return `<div class="reader-panel reader-placeholder">
    <h2 class="headline-sm">Memorandum order not found</h2>
    <p class="muted-sm">No record matches ${escapeHtml(year)} / ${escapeHtml(slug)}.</p>
    <a href="/" class="btn-outline btn-sm">Search memorandum orders</a>
  </div>`;
}

function hashTab() {
  const h = window.location.hash.replace(/^#/, '').toLowerCase();
  if (h === 'fulltext' || h === 'pdf') return h;
  return null;
}

function readerHtml(doc, { bodyHtml, fulltextError }) {
  const pdfHref = doc.pdfHref;
  const sourceHref = doc.sourceUrl || pdfHref;
  let body;
  if (bodyHtml) {
    body = `<div class="markdown">${bodyHtml}</div>`;
  } else if (fulltextError) {
    body = errorBlock(`Full text could not be loaded: ${fulltextError}`, { retry: false });
  } else {
    body = emptyBlock('<p>No full text is available for this record. Open the official PDF tab.</p>');
  }
  const requested = hashTab();
  const defaultTab =
    requested === 'fulltext'
      ? 'fulltext'
      : requested === 'pdf' && pdfHref
        ? 'pdf'
        : pdfHref
          ? 'pdf'
          : 'fulltext';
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
    <div class="reader-head reader-head-split">
      <div class="reader-head-main">
        <h2 class="reader-title">${escapeHtml(doc.title)}</h2>
        <p class="reader-meta-row">
          <span class="mono-muted tabular">${escapeHtml(doc.cmoReference || '—')}</span>
          <a class="cat-chip" href="${escapeHtml(routeHref('home', { category: doc.category || undefined }))}">${escapeHtml(categoryLabel(doc.category))}</a>
        </p>
      </div>
      <div class="reader-head-side">
        <div class="reader-cta-row">
          <button type="button" class="reader-cta" data-cite>
            ${icon('content_copy', 'btn-icon')}<span data-copy-label>Cite CMO</span>
          </button>
          ${sourceHref ? `<a href="${escapeHtml(sourceHref)}" target="_blank" rel="noopener noreferrer" class="reader-cta"><span>Open source</span>${icon('north_east', 'btn-icon')}</a>` : ''}
        </div>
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
        <div data-fulltext-view>
          ${body}
        </div>
      </div>
    </div>
  </div>`;
}

export function mountMemo(root, ctx) {
  const { api, store } = ctx;
  let destroyed = false;
  let seq = 0;
  const ref = ctx.params.id
    ? ctx.params.id
    : ctx.params.year && ctx.params.slug
      ? `${ctx.params.year}/${ctx.params.slug}`
      : '';

  root.innerHTML = `
    <section class="wrap orders-layout is-reading">
      <div class="orders-reader-col">
        <a class="btn-outline btn-sm reader-back" href="/">
          ${icon('arrow_back', 'btn-icon')}<span>Search memorandum orders</span>
        </a>
        <div data-reader>${readerLoadingHtml()}</div>
      </div>
    </section>
  `;

  const readerEl = root.querySelector('[data-reader]');
  let activeSelectTab = null;

  function onHashChange() {
    const requested = hashTab();
    if (requested && activeSelectTab) activeSelectTab(requested, { updateHash: false });
  }
  window.addEventListener('hashchange', onHashChange);

  function wireReader(doc) {
    for (const citeBtn of readerEl.querySelectorAll('[data-cite]')) {
      citeBtn.addEventListener('click', () => {
        copyWithFeedback(citeBtn, citationFor(doc));
      });
    }

    const tabs = [...readerEl.querySelectorAll('[data-reader-tab]')];
    const panels = [...readerEl.querySelectorAll('[data-reader-panel]')];

    function selectTab(name, { updateHash = true } = {}) {
      const targetTab = tabs.find((t) => t.dataset.readerTab === name && !t.disabled);
      if (!targetTab) return;
      for (const tab of tabs) {
        const active = tab.dataset.readerTab === name;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
      }
      for (const panel of panels) {
        panel.hidden = panel.dataset.readerPanel !== name;
      }
      if (updateHash && window.location.hash !== `#${name}`) {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${name}`);
      }
    }

    activeSelectTab = selectTab;

    for (const tab of tabs) {
      tab.addEventListener('click', () => {
        if (!tab.disabled) selectTab(tab.dataset.readerTab);
      });
    }
  }

  async function load() {
    const current = ++seq;
    readerEl.innerHTML = readerLoadingHtml();

    try {
      let doc;
      if (ctx.params.id) {
        doc = await store.getDocument(ctx.params.id);
      } else {
        const record = await store.findDocumentByMemo(ctx.params.year, ctx.params.slug);
        if (current !== seq || destroyed) return;
        if (!record) {
          document.title = 'Memorandum order not found — Kurso Index';
          readerEl.innerHTML = readerNotFoundHtml(ctx.params.year, ctx.params.slug);
          return;
        }
        doc = await store.getDocument(record.id);
      }
      if (current !== seq || destroyed) return;

      const canonical = memoPath(doc);
      if (canonical !== window.location.pathname) {
        ctx.replaceUrl(`${canonical}${window.location.search}${window.location.hash}`);
      }
      document.title = `${doc.cmoReference || doc.title} — Kurso Index`;

      const markdown = stripLeadingHeaderBlock(stripLeadingHeading(doc.markdown));
      let bodyHtml = markdown.trim() ? renderMarkdown(markdown) : '';
      let fulltextError = null;
      if (!bodyHtml) {
        try {
          const fulltext = await api.getFulltext(doc);
          if (current !== seq || destroyed) return;
          bodyHtml = fulltext.text.trim() ? renderPlainText(fulltext.text) : '';
        } catch (err) {
          if (current !== seq || destroyed) return;
          fulltextError = errorMessage(err);
        }
      }
      readerEl.innerHTML = readerHtml(doc, { bodyHtml, fulltextError });
      wireReader(doc);
    } catch (err) {
      if (current !== seq || destroyed) return;
      readerEl.innerHTML = readerErrorHtml(err, ref);
      const retry = readerEl.querySelector('[data-retry]');
      retry?.addEventListener('click', () => load());
    }
  }

  void load();

  return () => {
    destroyed = true;
    window.removeEventListener('hashchange', onHashChange);
  };
}
