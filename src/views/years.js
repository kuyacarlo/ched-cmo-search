// Year index screen: per-year counts, peak year, and a year spotlight.
import {
  categoryLabel,
  formatNumber,
  formatYearRange,
  memoPath,
  seriesYears,
} from '../catalog.js';
import { routeHref } from '../router.js';
import { observeAutoload } from '../autoload.js';
import { emptyBlock, errorBlock, errorMessage, escapeHtml, loadingBlock } from '../ui.js';
import { mapLimit } from '../store.js';
import { sanitizeYear } from './shared.js';

const SPOTLIGHT_PAGE_SIZE = 4;
const SPOTLIGHT_AUTOLOAD_MAX = 12;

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
    spotlightItems: [],
    spotlightTotal: null,
    spotlightLoading: false,
    spotlightError: null,
    destroyed: false,
  };

  root.innerHTML = `
    <section class="hero wrap hero-border">
      <div class="hero-grid">
        <div class="hero-copy">
          <h1 class="display">Memorandum Orders by series year</h1>
          <p class="lede">Browse ${yearList.length} years of Commission on Higher Education issuances in chronological order. Select any series year to see its memorandum orders.</p>
        </div>
        <div class="hero-stats">
          <div class="stat-card stat-card-3">
            <div class="stat-cell">
              <span class="stat-label">Series years</span>
              <span class="stat-value tabular">${yearList.length}</span>
              <span class="stat-sub">${escapeHtml(formatYearRange(years))}</span>
            </div>
            <div class="stat-cell">
              <span class="stat-label">Total CMOs</span>
              <span class="stat-value tabular">${escapeHtml(formatNumber(discovery.records))}</span>
              <span class="stat-sub">indexed</span>
            </div>
            <div class="stat-cell">
              <span class="stat-label">Peak year</span>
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
          <h3 class="spotlight-title" data-spotlight-title>Choose a series year</h3>
          <span class="spotlight-meta tabular" data-spotlight-meta></span>
        </div>
        <div class="spotlight-cards" data-spotlight-cards>${loadingBlock('Loading year index…')}</div>
        <div class="autoload-sentinel" data-spotlight-sentinel aria-hidden="true"></div>
        <div class="spotlight-foot">
          <a href="#" class="text-link-strong" data-browse-year hidden>Browse year orders →</a>
        </div>
      </div>
    </section>
  `;

  const gridEl = root.querySelector('[data-year-grid]');
  const titleEl = root.querySelector('[data-spotlight-title]');
  const metaEl = root.querySelector('[data-spotlight-meta]');
  const cardsEl = root.querySelector('[data-spotlight-cards]');
  const browseYearEl = root.querySelector('[data-browse-year]');
  const peakYearEl = root.querySelector('[data-peak-year]');
  const peakCountEl = root.querySelector('[data-peak-count]');
  const spotlightSentinelEl = root.querySelector('[data-spotlight-sentinel]');

  const autoload = observeAutoload(spotlightSentinelEl, {
    canLoad: () =>
      !state.destroyed &&
      !state.spotlightLoading &&
      !state.spotlightError &&
      state.selectedYear !== null &&
      state.spotlightItems.length > 0 &&
      state.spotlightTotal !== null &&
      state.spotlightItems.length < state.spotlightTotal &&
      state.spotlightItems.length < SPOTLIGHT_AUTOLOAD_MAX,
    onLoad: () => loadSpotlightMore(),
  });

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
    const count =
      state.spotlightTotal ??
      state.counts.get(state.selectedYear) ??
      store.peekYearCount(state.selectedYear);
    const parts = [];
    if (count !== null && count !== undefined) parts.push(`${formatNumber(count)} records`);
    else parts.push('records count pending');
    metaEl.textContent = parts.join(' · ');
  }

  function spotCardHtml(doc, year) {
    const href = memoPath(doc);
    return `<article class="spot-card" data-href="${escapeHtml(href)}">
      <h4 class="spot-card-title">${escapeHtml(doc.title)}</h4>
      <p class="spot-card-meta">
        <span class="tabular">${escapeHtml(doc.cmoReference)}</span>
      </p>
      <div class="spot-card-foot">
        <a class="cat-chip" href="${escapeHtml(routeHref('home', { category: doc.category || undefined }))}">${escapeHtml(categoryLabel(doc.category))}</a>
        <a href="${escapeHtml(href)}" class="text-link-strong">Open</a>
      </div>
    </article>`;
  }

  function renderSpotlightCards() {
    const year = state.selectedYear;
    let html = state.spotlightItems.map((doc) => spotCardHtml(doc, year)).join('');
    if (state.spotlightError) {
      html += errorBlock(errorMessage(state.spotlightError), { retry: true });
    }
    cardsEl.innerHTML = html;
    if (state.spotlightError) {
      cardsEl.querySelector('[data-retry]')?.addEventListener('click', () => {
        state.spotlightError = null;
        loadSpotlightMore();
      });
    }
    autoload.recheck();
  }

  async function loadSpotlightMore() {
    const year = state.selectedYear;
    const seq = state.spotlightSeq;
    if (
      year === null ||
      state.spotlightLoading ||
      state.spotlightTotal === null ||
      state.spotlightItems.length >= state.spotlightTotal ||
      state.spotlightItems.length >= SPOTLIGHT_AUTOLOAD_MAX
    ) {
      return;
    }
    const limit = Math.min(SPOTLIGHT_PAGE_SIZE, SPOTLIGHT_AUTOLOAD_MAX - state.spotlightItems.length);
    if (limit <= 0) return;
    state.spotlightLoading = true;
    state.spotlightError = null;
    try {
      const res = await store.listDocuments({
        year,
        limit,
        offset: state.spotlightItems.length,
      });
      if (seq !== state.spotlightSeq || state.destroyed || state.selectedYear !== year) return;
      const seen = new Set(state.spotlightItems.map((doc) => doc.id));
      state.spotlightItems = [
        ...state.spotlightItems,
        ...res.items.filter((doc) => !seen.has(doc.id)),
      ];
      state.spotlightTotal = res.meta.total;
    } catch (err) {
      if (seq !== state.spotlightSeq || state.destroyed || state.selectedYear !== year) return;
      state.spotlightError = err;
    } finally {
      if (seq === state.spotlightSeq) state.spotlightLoading = false;
    }
    if (seq !== state.spotlightSeq || state.destroyed || state.selectedYear !== year) return;
    updateSpotlightMeta();
    renderSpotlightCards();
  }

  async function loadSpotlight(year) {
    const seq = ++state.spotlightSeq;
    state.spotlightItems = [];
    state.spotlightTotal = null;
    state.spotlightLoading = false;
    state.spotlightError = null;
    titleEl.textContent = `Memorandum Orders, Series of ${year}`;
    browseYearEl.href = routeHref('home', { year });
    browseYearEl.hidden = false;
    updateSpotlightMeta();
    cardsEl.innerHTML = loadingBlock(`Loading ${year} memorandum orders…`);

    try {
      const res = await store.listDocuments({ year, limit: SPOTLIGHT_PAGE_SIZE, offset: 0 });
      if (seq !== state.spotlightSeq || state.destroyed) return;
      state.spotlightItems = res.items;
      state.spotlightTotal = res.meta.total;
      state.counts.set(year, res.meta.total);
      updateSpotlightMeta();
      if (!res.items.length) {
        cardsEl.innerHTML = emptyBlock(`<p>No memorandum orders were found for ${year}.</p>`);
        return;
      }
      renderSpotlightCards();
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

  cardsEl.addEventListener('click', (event) => {
    if (event.target.closest('a, button')) return;
    const card = event.target.closest('[data-href]');
    if (card) ctx.navigate(card.dataset.href);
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
    autoload.stop();
  };
}
