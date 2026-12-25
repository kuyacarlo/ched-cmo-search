// Policy categories taxonomy screen.
import {
  categoryDescription,
  categoryLabel,
  formatNumber,
  formatYearRange,
} from '../catalog.js';
import { errorBlock, errorMessage, escapeHtml, icon } from '../ui.js';
import { resolveCategories } from './shared.js';

export function mountCategories(root, ctx) {
  const { store, discovery } = ctx;
  const categories = resolveCategories(discovery);
  const recordsText = discovery ? formatNumber(discovery.records) : '…';
  const range = formatYearRange(discovery?.years);
  const destroyed = { value: false };

  root.innerHTML = `
    <section class="hero wrap hero-border">
      <div class="hero-pill">${icon('category')}<span>Policy taxonomy — ${escapeHtml(String(categories.length))} core areas across ${escapeHtml(recordsText)} CMOs</span></div>
      <div class="hero-grid hero-grid-end">
        <div class="hero-copy">
          <h1 class="display">CHED policies, organized by domain.</h1>
          <p class="lede">Every CHED Memorandum Order${range ? ` from ${escapeHtml(String(discovery.years.min))} to ${escapeHtml(String(discovery.years.max))}` : ''} is classified into ${escapeHtml(String(categories.length))} policy areas. Open any category to filter matching orders, OCR text, and official PDFs.</p>
        </div>
        <div class="hero-stats">
          <div class="stat-card stat-card-2">
            <div class="stat-cell">
              <span class="stat-label">CATEGORIES</span>
              <span class="stat-value tabular">${escapeHtml(String(categories.length))}</span>
            </div>
            <div class="stat-divider" aria-hidden="true"></div>
            <div class="stat-cell">
              <span class="stat-label">TOTAL RECORDS</span>
              <span class="stat-value tabular">${escapeHtml(recordsText)}</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="wrap category-list" data-categories>
      ${categories
        .map((slug, index) => {
          const count = store.peekCategoryCount(slug);
          const docs = store.peekCategoryDocs(slug);
          return `<article class="category-row" data-category-row="${escapeHtml(slug)}">
            <div class="category-index tabular">${String(index + 1).padStart(2, '0')}</div>
            <div class="category-main">
              <div class="category-title-row">
                <h2 class="category-title">${escapeHtml(categoryLabel(slug))}</h2>
                <span class="count-pill${index === 0 ? ' count-pill-blue' : ''} tabular" data-cat-count>${count !== null ? `${formatNumber(count)} CMOs` : '…'}</span>
              </div>
              <p class="category-desc">${escapeHtml(categoryDescription(slug))}</p>
              <div class="category-reps" data-cat-reps>
                ${
                  docs
                    ? docs.length
                      ? docs
                          .map(
                            (doc) =>
                              `<a class="rep-chip tabular" href="/memorandum-orders?id=${encodeURIComponent(doc.id)}&category=${encodeURIComponent(slug)}">${escapeHtml(doc.cmoReference)}</a>`,
                          )
                          .join('')
                      : '<span class="muted-sm">No records in this category.</span>'
                    : '<span class="muted-sm">Loading examples…</span>'
                }
              </div>
            </div>
            <div class="category-action">
              <a href="/memorandum-orders?category=${encodeURIComponent(slug)}" class="btn-outline">
                <span data-browse-label>Browse ${count !== null ? formatNumber(count) : 'all'} orders</span>
                ${icon('arrow_forward', 'btn-icon')}
              </a>
            </div>
          </article>`;
        })
        .join('')}
    </section>
  `;

  for (const slug of categories) {
    const row = root.querySelector(`[data-category-row="${CSS.escape(slug)}"]`);
    if (!row) continue;
    const countEl = row.querySelector('[data-cat-count]');
    const repsEl = row.querySelector('[data-cat-reps]');
    const browseLabel = row.querySelector('[data-browse-label]');

    const countPromise = store
      .loadCategoryCount(slug)
      .then((total) => {
        if (destroyed.value) return;
        countEl.textContent = `${formatNumber(total)} CMOs`;
        browseLabel.textContent = `Browse ${formatNumber(total)} orders`;
      })
      .catch((err) => {
        if (destroyed.value) return;
        countEl.textContent = 'Count unavailable';
        countEl.title = errorMessage(err);
      });

    const docsPromise = store
      .loadCategoryDocs(slug, 3)
      .then((docs) => {
        if (destroyed.value) return;
        if (!docs.length) {
          repsEl.innerHTML = '<span class="muted-sm">No records in this category.</span>';
          return;
        }
        repsEl.innerHTML = docs
          .map(
            (doc) =>
              `<a class="rep-chip tabular" href="/memorandum-orders?id=${encodeURIComponent(doc.id)}&category=${encodeURIComponent(slug)}">${escapeHtml(doc.cmoReference)}</a>`,
          )
          .join('');
      })
      .catch((err) => {
        if (destroyed.value) return;
        repsEl.innerHTML = errorBlock(errorMessage(err), { retry: false });
      });

    void Promise.allSettled([countPromise, docsPromise]);
  }

  return () => {
    destroyed.value = true;
  };
}
