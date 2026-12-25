// Year index screen: per-year counts, peak year, and a year spotlight.
import {
  categoryLabel,
  formatNumber,
  formatYearRange,
  seriesYears,
} from '../catalog.js';
import { routeHref } from '../router.js';
import { emptyBlock, errorBlock, errorMessage, escapeHtml, icon, loadingBlock } from '../ui.js';
import { mapLimit } from '../store.js';
import { sanitizeYear } from './shared.js';

export function mountYears(root, ctx) {
  const { store, discovery } = ctx;
  const years = discovery?.years || null;

  if (!years || !Number.isFinite(years.min) || !Number.isFinite(years.max)) {
    root.innerHTML = `<section class="wrap section-pad">
      ${errorBlock('Year metadata is not available right now.', { retry: false })}
      <p><button type="button" class="btn-outline" data-retry-discovery>Try again</button></p>
    </section>`;
    root.querySelector('[data-retry-discovery]')?.addEventListener('click', () => ctx.reloadDiscovery());
    return () => {};
  }

  const yearList = seriesYears(years);
  const initialYear = sanitizeYear(ctx.query.year, years);
  const state = {
    selectedYear: initialYear ? Number(initialYear) : null,
    userSelected: Boolean(initialYear),
    peakYear: null,
    peakCount: null,
    counts: new Map(),
    spotlightSeq: 0,
    destroyed: false,
  };

  root.innerHTML = `
    <section class="hero wrap hero-border">
      <div class="hero-pill">${icon('calendar_month')}<span>Chronological series index — ${years.min} through ${years.max}</span></div>
      <div class="hero-grid">
        <div class="hero-copy">
          <h1 class="display">Memorandum Orders by series year.</h1>
          <p class="lede">Browse ${yearList.length} years of Commission on Higher Education issuances in chronological order. Select any series year to inspect its list of CMOs.</p>
        </div>
        <div class="hero-stats">
          <div class="stat-card stat-card-3">
            <div class="stat-cell">
              <span class="stat-label">SERIES YEARS</span>
              <span class="stat-value tabular">${yearList.length}</span>
              <span class="stat-sub">${escapeHtml(formatYearRange(years))}</span>
            </div>
            <div class="stat-cell">
              <span class="stat-label">TOTAL CMOs</span>
              <span class="stat-value tabular">${escapeHtml(formatNumber(discovery.records))}</span>
              <span class="stat-sub">indexed</span>
            </div>
            <div class="stat-cell">
              <span class="stat-label">PEAK YEAR</span>
              <span class="stat-value tabular" data-peak-year>…</span>
              <span class="stat-sub" data-peak-count>loading counts</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="wrap years-section">
      <div class="section-row">
        <h2 class="headline-md">All ${yearList.length} series years</h2>
        <span class="mono-muted">Click a year to inspect</span>
      </div>

      <div class="year-grid" data-year-grid>
        ${yearList
          .map(
            (year) => `<button type="button" class="year-card" data-year-card="${year}" aria-pressed="false">
              <span class="year-card-top">
                <span class="year-card-year tabular">${year}</span>
                <span class="peak-badge" data-peak-badge="${year}" hidden>Peak</span>
              </span>
              <span class="year-card-count tabular" data-year-count="${year}">… CMOs</span>
            </button>`,
          )
          .join('')}
      </div>

      <div class="spotlight" data-spotlight>
        <div class="spotlight-head">
          <div class="spotlight-head-left">
            <span class="spotlight-badge tabular" data-spotlight-badge>Series</span>
            <h3 class="spotlight-title" data-spotlight-title>Choose a series year</h3>
          </div>
          <span class="spotlight-meta tabular" data-spotlight-meta></span>
        </div>
        <div class="spotlight-cards" data-spotlight-cards>${loadingBlock('Loading year index…')}</div>
        <div class="spotlight-foot">
          <a href="#" class="text-link-strong" data-browse-year hidden>Browse year orders →</a>
        </div>
      </div>
    </section>
  `;

  const gridEl = root.querySelector('[data-year-grid]');
  const badgeEl = root.querySelector('[data-spotlight-badge]');
  const titleEl = root.querySelector('[data-spotlight-title]');
  const metaEl = root.querySelector('[data-spotlight-meta]');
  const cardsEl = root.querySelector('[data-spotlight-cards]');
  const browseYearEl = root.querySelector('[data-browse-year]');
  const peakYearEl = root.querySelector('[data-peak-year]');
  const peakCountEl = root.querySelector('[data-peak-count]');

  function updateCardStates() {
    for (const card of gridEl.querySelectorAll('[data-year-card]')) {
      const year = Number(card.dataset.yearCard);
      const selected = year === state.selectedYear;
      card.classList.toggle('selected', selected);
      card.setAttribute('aria-pressed', String(selected));
      const peakBadge = card.querySelector('[data-peak-badge]');
      if (peakBadge) peakBadge.hidden = year !== state.peakYear;
    }
  }

  function updatePeakStat() {
    if (state.peakYear === null) {
      peakYearEl.textContent = '—';
      peakCountEl.textContent = 'counts unavailable';
      return;
    }
    peakYearEl.textContent = String(state.peakYear);
    peakCountEl.textContent = `${formatNumber(state.peakCount)} CMOs`;
  }

  function updateSpotlightMeta() {
    if (!state.selectedYear) {
      metaEl.textContent = '';
      return;
    }
    const count = state.counts.get(state.selectedYear) ?? store.peekYearCount(state.selectedYear);
    const parts = [];
    if (count !== null && count !== undefined) parts.push(`${formatNumber(count)} records`);
    else parts.push('records count pending');
    metaEl.textContent = parts.join(' · ');
  }

  async function loadSpotlight(year) {
    const seq = ++state.spotlightSeq;
    badgeEl.textContent = `Series of ${year}`;
    titleEl.textContent = `Memorandum Orders, Series of ${year}`;
    browseYearEl.href = routeHref('orders', { year });
    browseYearEl.hidden = false;
    updateSpotlightMeta();
    cardsEl.innerHTML = loadingBlock(`Loading ${year} memorandum orders…`);

    try {
      const docs = await store.loadYearDocs(year, 2);
      if (seq !== state.spotlightSeq || state.destroyed) return;
      if (!docs.length) {
        cardsEl.innerHTML = emptyBlock(`<p>No memorandum orders were found for ${year}.</p>`);
        return;
      }
      cardsEl.innerHTML = docs
        .map((doc) => {
          const href = routeHref('orders', { id: doc.id, year });
          return `<article class="spot-card">
            <div class="spot-card-top">
              <span class="spot-card-ref tabular">${escapeHtml(doc.cmoReference)}</span>
              <span class="spot-card-cat">${escapeHtml(categoryLabel(doc.category))}</span>
            </div>
            <h4 class="spot-card-title">${escapeHtml(doc.title)}</h4>
            <div class="spot-card-foot">
              <span class="mono-muted">OCR · PDF</span>
              <a href="${href}" class="text-link-strong">Open →</a>
            </div>
          </article>`;
        })
        .join('');
    } catch (err) {
      if (seq !== state.spotlightSeq || state.destroyed) return;
      cardsEl.innerHTML = errorBlock(errorMessage(err), { retry: true });
      const retry = cardsEl.querySelector('[data-retry]');
      retry?.addEventListener('click', () => loadSpotlight(year));
    }
  }

  function selectYear(year, { user = false } = {}) {
    if (!Number.isFinite(year)) return;
    if (user) state.userSelected = true;
    state.selectedYear = year;
    ctx.replaceUrl(routeHref('years', { year }));
    updateCardStates();
    updateSpotlightMeta();
    loadSpotlight(year);
  }

  gridEl.addEventListener('click', (event) => {
    const card = event.target.closest('[data-year-card]');
    if (!card) return;
    selectYear(Number(card.dataset.yearCard), { user: true });
  });

  if (state.selectedYear) {
    updateCardStates();
    loadSpotlight(state.selectedYear);
  }

  // Load per-year counts (27 requests, bounded concurrency, cached).
  mapLimit(yearList, 6, async (year) => {
    const countEl = gridEl.querySelector(`[data-year-count="${year}"]`);
    try {
      const total = await store.loadYearCount(year);
      if (state.destroyed) return null;
      state.counts.set(year, total);
      if (countEl) countEl.textContent = `${formatNumber(total)} CMOs`;
      return { year, total };
    } catch {
      if (state.destroyed) return null;
      if (countEl) countEl.textContent = '— CMOs';
      return null;
    }
  }).then((results) => {
    if (state.destroyed) return;
    let bestYear = null;
    let bestCount = -1;
    for (const year of yearList) {
      const total = state.counts.get(year);
      if (total === undefined) continue;
      if (total > bestCount) {
        bestCount = total;
        bestYear = year;
      }
    }
    if (bestYear !== null && bestCount >= 0 && results.some(Boolean)) {
      state.peakYear = bestYear;
      state.peakCount = bestCount;
    }
    updatePeakStat();
    updateCardStates();
    if (!state.selectedYear && state.peakYear !== null) {
      selectYear(state.peakYear);
    } else if (!state.selectedYear) {
      const fallback = yearList[0] ?? years.max;
      selectYear(fallback);
    } else {
      updateSpotlightMeta();
    }
  });

  return () => {
    state.destroyed = true;
  };
}
