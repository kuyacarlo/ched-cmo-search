// Home & Browse screen.
import {
  categoryLabel,
  formatNumber,
  formatUpdated,
  formatYearRange,
  seriesYears,
} from '../catalog.js';
import { routeHref } from '../router.js';
import { observeAutoload } from '../autoload.js';
import { emptyBlock, errorBlock, errorMessage, escapeHtml, icon, loadingBlock } from '../ui.js';
import {
  categoryChipHtml,
  featuredYears,
  menuSelectHtml,
  mountMenuSelect,
  programCardHtml,
  resolveCategories,
  sanitizeCategory,
  sanitizeYear,
  syncChipStates,
  yearChipHtml,
} from './shared.js';

const PAGE_SIZE = 8;

export function mountHome(root, ctx) {
  const { api, store, discovery } = ctx;
  const categories = resolveCategories(discovery);
  const years = discovery?.years || null;
  const yearList = years ? seriesYears(years) : [];

  const mode = ctx.query.dataset === 'curricula' ? 'curricula' : 'orders';

  const state = {
    year: sanitizeYear(ctx.query.year, years),
    category: sanitizeCategory(ctx.query.category, categories),
    sort: ctx.query.sort === 'oldest' ? 'oldest' : 'newest',
    discipline: (ctx.query.discipline || '').trim(),
    programQuery: (ctx.query.pq || '').trim(),
    programs: null,
    programsError: null,
    items: [],
    total: null,
    loading: false,
    error: null,
    requestId: 0,
    destroyed: false,
  };

  const allYears = yearList;
  const notableYears = featuredYears(years);

  root.innerHTML = `
    <section class="hero wrap">
      <div class="hero-grid">
        <div class="hero-copy">
          <h1 class="display">CHED Memorandum Orders, 2000–2026</h1>
          <p class="lede">Search Commission on Higher Education Memorandum Orders by number, title, subject, issue, or keyword.</p>
        </div>
        <div class="hero-stats">
          <div class="stat-card stat-card-3">
            <div class="stat-cell">
              <span class="stat-label">Memorandum orders</span>
              <span class="stat-value tabular">${escapeHtml(formatNumber(discovery?.records ?? null))}</span>
              <span class="stat-sub">${escapeHtml(formatYearRange(years) || '—')}</span>
            </div>
            <div class="stat-cell">
              <span class="stat-label">Categories</span>
              <span class="stat-value tabular">${escapeHtml(String(categories.length || '—'))}</span>
              <span class="stat-sub">policy areas</span>
            </div>
            <div class="stat-cell">
              <span class="stat-label">Index updated</span>
              <span class="stat-value stat-value-sm">${escapeHtml(formatUpdated(discovery?.updatedAt) || '—')}</span>
              <span class="stat-sub">last index build</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="wrap home-search-section">
      <div class="search-panel">
        <div class="search-panel-intro">
          <div class="search-panel-copy">
            <h2 class="headline-sm">${mode === 'curricula' ? 'Search program curricula' : 'Search memorandum orders'}</h2>
            <p class="muted-sm">${mode === 'curricula' ? 'Filter programs by name, abbreviation, discipline, or alias.' : 'Use a CMO number, policy topic, or program name.'}</p>
          </div>
        </div>
        <form class="home-search-form" role="search" novalidate>
          <div class="search-field search-field-lg">
            ${icon('search', 'input-icon')}
            <label class="sr-only" for="home-search-input">${mode === 'curricula' ? 'Search program curricula' : 'Search memorandum orders'}</label>
            <input id="home-search-input" type="search" autocomplete="off" placeholder='${mode === 'curricula' ? 'Search BS Civil Engineering, nursing, or business' : 'Search CMO 46, "teacher education", or topic'}' />
            <button type="submit" class="btn-primary">
              <span>Search</span>${icon('arrow_forward', 'btn-icon')}
            </button>
          </div>
          <p class="form-error" data-search-error role="alert" hidden></p>
          <div class="home-controls${mode === 'curricula' ? ' home-controls-single' : ''}">
            ${menuSelectHtml({
              id: 'browse',
              label: 'Browse',
              ariaLabel: 'Browse resource type',
              value: mode === 'curricula' ? 'curricula' : 'orders',
              options: [
                { value: 'orders', label: 'Memorandum Orders' },
                { value: 'curricula', label: 'Program Curriculums' },
                { value: 'categories', label: 'Categories' },
                { value: 'years', label: 'Year Index' },
              ],
            })}
            ${mode === 'orders'
              ? menuSelectHtml({
                  id: 'year',
                  label: 'Year',
                  ariaLabel: 'Filter by year',
                  value: state.year,
                  options: [
                    { value: '', label: 'Any year' },
                    ...allYears.map((y) => ({ value: String(y), label: String(y) })),
                  ],
                })
              : ''}
          </div>
          <p class="helper">${mode === 'curricula' ? 'Try a program name, abbreviation, or discipline.' : 'Try “teacher education”, “scholarship”, “Curriculum program”, or “CMO No. 46, Series of 2012”.'}</p>
        </form>
      </div>
    </section>

    <section class="wrap home-library">
      <div class="section-head">
        <div class="section-head-copy">
          <h2 class="headline-lg">Browse CHED resources</h2>
        </div>
        <p class="section-note">${mode === 'curricula' ? 'Open any program for term-by-term course tables, CHED source PDFs, and shared corrections.' : 'Open any result for its full OCR text, PDF, citation details, and JSON API links.'}</p>
      </div>

      <div class="toolbar">
        <div class="segmented" role="group" aria-label="Browse mode">
          <a href="/" class="seg${mode === 'orders' ? ' active' : ''}"${mode === 'orders' ? ' aria-current="page"' : ''}>Memorandum Orders</a>
          <a href="/?dataset=curricula" class="seg${mode === 'curricula' ? ' active' : ''}"${mode === 'curricula' ? ' aria-current="page"' : ''}>Program Curriculums</a>
        </div>
        ${mode === 'orders'
          ? menuSelectHtml({
              id: 'sort',
              label: 'Sort',
              value: state.sort,
              options: [
                { value: 'newest', label: 'Newest first' },
                { value: 'oldest', label: 'Oldest first' },
              ],
            })
          : ''}
      </div>

      <div class="filter-panel">
        ${mode === 'orders'
          ? `
        <div class="filter-row">
          <span class="filter-label">Year</span>
          <div class="chips" data-year-chips>
            <button type="button" class="chip chip-pill${state.year ? '' : ' active'}" data-year="" aria-pressed="${state.year ? 'false' : 'true'}">All</button>
            ${notableYears.map((y) => yearChipHtml(y, { active: String(y) === String(state.year) })).join('')}
          </div>
        </div>
        <div class="filter-row filter-row-divider">
          <span class="filter-label">Category</span>
          <div class="chips" data-cat-chips>
            <button type="button" class="chip chip-pill${state.category ? '' : ' active'}" data-category="" aria-pressed="${state.category ? 'false' : 'true'}">All</button>
            ${categories.map((slug) => categoryChipHtml(slug, { active: slug === state.category, count: store.peekCategoryCount(slug) })).join('')}
          </div>
        </div>`
          : `
        <div class="filter-row">
          <span class="filter-label">Discipline</span>
          <div class="chips" data-discipline-chips><span class="muted-sm">Loading…</span></div>
        </div>`}
      </div>

      <div class="results-row">
        <div class="results-row-left">
          <span class="tabular" data-results-count>Loading…</span>
          <button type="button" class="text-link" data-clear-filters hidden>Clear filters</button>
        </div>
        <a href="${mode === 'curricula' ? '/curricula' : '/memorandum-orders'}" class="text-link-strong">${mode === 'curricula' ? 'Open curriculum library' : 'Browse all records'}</a>
      </div>

      <p class="sr-only" role="status" aria-live="polite" data-live-status></p>
      <div class="card-grid" data-cards></div>
      ${mode === 'orders' ? `<div class="load-more-wrap"><button type="button" class="btn-pill" data-load-more hidden>Load more</button></div>` : ''}
    </section>
  `;

  const cardsEl = root.querySelector('[data-cards]');
  const resultsCountEl = root.querySelector('[data-results-count]');
  const clearBtn = root.querySelector('[data-clear-filters]');
  const loadMoreBtn = root.querySelector('[data-load-more]');
  const yearChipsEl = root.querySelector('[data-year-chips]');
  const catChipsEl = root.querySelector('[data-cat-chips]');
  const disciplineChipsEl = root.querySelector('[data-discipline-chips]');
  const searchForm = root.querySelector('.home-search-form');
  const searchInput = root.querySelector('#home-search-input');
  const searchError = root.querySelector('[data-search-error]');
  const liveStatus = root.querySelector('[data-live-status]');

  const browseMenu = mountMenuSelect(root.querySelector('[data-menu-select="browse"]'), {
    onPick: (target) => {
      if (target === 'curricula') ctx.navigate(routeHref('curricula'));
      else if (target === 'categories') ctx.navigate(routeHref('categories'));
      else if (target === 'years') ctx.navigate(routeHref('years'));
      else ctx.navigate(routeHref('orders'));
    },
  });
  const yearMenu = yearChipsEl
    ? mountMenuSelect(root.querySelector('[data-menu-select="year"]'), {
        onPick: (value) => {
          state.year = value;
          applyFilterChange();
        },
      })
    : null;
  const sortMenuEl = root.querySelector('[data-menu-select="sort"]');
  const sortMenu = sortMenuEl
    ? mountMenuSelect(sortMenuEl, {
        onPick: (value) => {
          state.sort = value === 'oldest' ? 'oldest' : 'newest';
          syncUrl();
          loadPage({ reset: true });
        },
      })
    : null;
  const menus = [browseMenu, yearMenu, sortMenu].filter(Boolean);

  const autoload = loadMoreBtn
    ? observeAutoload(loadMoreBtn, {
        canLoad: () => !state.destroyed && !state.loading && !state.error && state.total !== null && state.items.length < state.total,
        onLoad: () => loadPage(),
      })
    : { stop() {}, recheck() {} };

  function syncUrl() {
    const href =
      mode === 'curricula'
        ? routeHref('home', {
            dataset: 'curricula',
            pq: state.programQuery || undefined,
            discipline: state.discipline || undefined,
          })
        : routeHref('home', {
            year: state.year || undefined,
            category: state.category || undefined,
            sort: state.sort !== 'newest' ? state.sort : undefined,
          });
    ctx.replaceUrl(href);
  }

  function updateToolbar() {
    const filtered = Boolean(state.year || state.category);
    clearBtn.hidden = !filtered;
    if (state.error) {
      resultsCountEl.textContent = 'Results unavailable';
    } else if (state.total === null) {
      resultsCountEl.textContent = 'Loading…';
    } else {
      const unit = state.total === 1 ? 'result' : 'results';
      resultsCountEl.textContent = `${formatNumber(state.total)} ${filtered ? 'matching ' : ''}${unit}`;
    }
  }

  function cardHtml(doc) {
    const href = `/memorandum-orders?id=${encodeURIComponent(doc.id)}`;
    return `<article class="doc-card" data-href="${escapeHtml(href)}">
      <h3 class="doc-card-title"><a href="${href}">${escapeHtml(doc.title)}</a></h3>
      <p class="doc-card-meta">
        <span class="tabular">${escapeHtml(doc.cmoReference)}</span>
      </p>
      <div class="doc-card-foot">
        <a class="cat-chip" href="/memorandum-orders?category=${encodeURIComponent(doc.category)}">${escapeHtml(categoryLabel(doc.category))}</a>
        <a href="${href}" class="open-link"><span>Open</span>${icon('arrow_forward', 'btn-icon')}</a>
      </div>
    </article>`;
  }

  function renderCards() {
    if (state.error) {
      cardsEl.innerHTML = errorBlock(errorMessage(state.error), { retry: true });
      loadMoreBtn.hidden = true;
      return;
    }
    if (state.loading && state.items.length === 0) {
      cardsEl.innerHTML = loadingBlock('Loading memorandum orders…');
      loadMoreBtn.hidden = true;
      return;
    }
    if (state.items.length === 0) {
      cardsEl.innerHTML = emptyBlock(
        `<p>No memorandum orders match those filters.</p>
         <button type="button" class="btn-outline btn-xs" data-clear-empty>Clear filters</button>`,
      );
      loadMoreBtn.hidden = true;
      return;
    }
    cardsEl.innerHTML = state.items.map(cardHtml).join('');
    const hasMore = state.total !== null && state.items.length < state.total;
    loadMoreBtn.hidden = !hasMore;
    loadMoreBtn.disabled = state.loading;
    autoload.recheck();
  }

  async function loadPage({ reset = false } = {}) {
    if (reset) {
      state.items = [];
      state.total = null;
    }
    const requestId = ++state.requestId;
    state.loading = true;
    state.error = null;
    updateToolbar();
    renderCards();
    if (reset && state.items.length === 0) cardsEl.innerHTML = loadingBlock('Loading memorandum orders…');

    const filters = {
      year: state.year || undefined,
      category: state.category || undefined,
    };
    try {
      let page;
      if (state.sort === 'oldest') {
        let total = state.total;
        if (total === null) {
          const countRes = await store.listDocuments({ ...filters, limit: 1 });
          if (requestId !== state.requestId || state.destroyed) return;
          total = countRes.meta.total;
          state.total = total;
          if (total === 0) {
            state.loading = false;
            renderCards();
            updateToolbar();
            return;
          }
        }
        const loaded = state.items.length;
        const remaining = Math.max(0, total - loaded);
        if (remaining === 0) {
          state.loading = false;
          renderCards();
          updateToolbar();
          return;
        }
        const limit = Math.min(PAGE_SIZE, remaining);
        const offset = Math.max(0, total - loaded - PAGE_SIZE);
        const res = await store.listDocuments({ ...filters, limit, offset });
        page = { items: [...res.items].reverse(), total: res.meta.total };
      } else {
        const res = await store.listDocuments({ ...filters, limit: PAGE_SIZE, offset: state.items.length });
        page = { items: res.items, total: res.meta.total };
      }

      if (requestId !== state.requestId || state.destroyed) return;
      state.items = [...state.items, ...page.items];
      state.total = page.total;
      state.loading = false;
      renderCards();
      updateToolbar();
      liveStatus.textContent = `${state.items.length} of ${state.total} memorandum orders shown.`;
    } catch (err) {
      if (requestId !== state.requestId || state.destroyed) return;
      state.loading = false;
      state.error = err;
      renderCards();
      updateToolbar();
    }
  }

  function applyFilterChange() {
    syncChipStates(yearChipsEl, 'data-year', state.year);
    syncChipStates(catChipsEl, 'data-category', state.category);
    syncUrl();
    loadPage({ reset: true });
  }

  // ---- Program curricula mode ----
  const programDisciplines = () =>
    [...new Set((state.programs || []).map((p) => p.discipline || 'Unclassified'))].sort((a, b) => a.localeCompare(b));

  function renderDisciplineChips() {
    if (!disciplineChipsEl) return;
    const list = programDisciplines();
    if (state.discipline && !list.includes(state.discipline)) state.discipline = '';
    disciplineChipsEl.innerHTML =
      `<button type="button" class="chip chip-pill${state.discipline ? '' : ' active'}" data-discipline="" aria-pressed="${state.discipline ? 'false' : 'true'}">All</button>` +
      list
        .map(
          (d) =>
            `<button type="button" class="chip chip-pill${d === state.discipline ? ' active' : ''}" data-discipline="${escapeHtml(d)}" aria-pressed="${d === state.discipline}">${escapeHtml(d)}</button>`,
        )
        .join('');
  }

  function filteredPrograms() {
    const q = state.programQuery.trim().toLowerCase();
    return (state.programs || []).filter((item) => {
      const haystack = [item.name, item.abbreviation, item.discipline, ...(item.aliases || [])]
        .join(' ')
        .toLowerCase();
      const disc = item.discipline || 'Unclassified';
      return (!q || haystack.includes(q)) && (!state.discipline || disc === state.discipline);
    });
  }

  function renderPrograms() {
    if (state.programsError) {
      cardsEl.innerHTML = errorBlock(`Could not load program curricula: ${errorMessage(state.programsError)}`);
      resultsCountEl.textContent = 'Programs unavailable';
      clearBtn.hidden = true;
      return;
    }
    if (!state.programs) {
      cardsEl.innerHTML = loadingBlock('Loading program curricula…');
      resultsCountEl.textContent = 'Loading…';
      return;
    }
    const items = filteredPrograms();
    const filtered = Boolean(state.programQuery.trim() || state.discipline);
    clearBtn.hidden = !filtered;
    resultsCountEl.textContent = `${items.length} ${items.length === 1 ? 'program' : 'programs'}${filtered ? ' matching' : ''}`;
    cardsEl.innerHTML = items.length
      ? items.map(programCardHtml).join('')
      : emptyBlock(
          `<p>No programs match those filters.</p>
           <button type="button" class="btn-outline btn-xs" data-clear-empty>Clear filters</button>`,
        );
    liveStatus.textContent = `${items.length} programs shown.`;
  }

  function applyProgramFilter() {
    syncUrl();
    renderPrograms();
  }

  async function loadPrograms() {
    try {
      const res = await fetch('/curricula/index.json');
      if (!res.ok) throw new Error(`Curriculum index returned ${res.status}.`);
      state.programs = (await res.json()).programs || [];
    } catch (err) {
      state.programsError = err;
    }
    if (state.destroyed) return;
    renderDisciplineChips();
    renderPrograms();
  }

  // Category counts (cached across screens).
  if (mode === 'orders') {
    for (const slug of categories) {
      if (store.peekCategoryCount(slug) !== null) continue;
      store
        .loadCategoryCount(slug)
        .then((total) => {
          if (state.destroyed || !catChipsEl) return;
          const chip = catChipsEl.querySelector(`[data-category="${CSS.escape(slug)}"] .chip-count`);
          if (chip) chip.textContent = ` (${formatNumber(total)})`;
        })
        .catch(() => {
          if (state.destroyed || !catChipsEl) return;
          const chip = catChipsEl.querySelector(`[data-category="${CSS.escape(slug)}"] .chip-count`);
          if (chip) chip.textContent = '';
        });
    }
  }

  if (mode === 'orders') {
    yearChipsEl.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-year]');
      if (!chip) return;
      const value = chip.dataset.year;
      state.year = !value || state.year === value ? '' : value;
      yearMenu.setValue(state.year);
      applyFilterChange();
    });

    catChipsEl.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-category]');
      if (!chip) return;
      const value = chip.dataset.category;
      state.category = !value || state.category === value ? '' : value;
      applyFilterChange();
    });
  } else {
    disciplineChipsEl.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-discipline]');
      if (!chip) return;
      state.discipline = chip.dataset.discipline || '';
      for (const el of disciplineChipsEl.querySelectorAll('[data-discipline]')) {
        const active = el === chip;
        el.classList.toggle('active', active);
        el.setAttribute('aria-pressed', String(active));
      }
      applyProgramFilter();
    });

    searchInput.addEventListener('input', (event) => {
      state.programQuery = event.currentTarget.value;
      applyProgramFilter();
    });
    if (state.programQuery) searchInput.value = state.programQuery;
  }

  clearBtn.addEventListener('click', () => {
    if (mode === 'curricula') {
      state.discipline = '';
      state.programQuery = '';
      searchInput.value = '';
      renderDisciplineChips();
      applyProgramFilter();
      return;
    }
    state.year = '';
    state.category = '';
    yearMenu.setValue('');
    applyFilterChange();
  });

  if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', () => {
      if (!state.loading) loadPage();
    });
  }

  cardsEl.addEventListener('click', (event) => {
    if (mode === 'orders' && event.target.closest('[data-retry]')) {
      loadPage({ reset: state.items.length === 0 });
      return;
    }
    if (event.target.closest('[data-clear-empty]')) {
      if (mode === 'curricula') {
        state.discipline = '';
        state.programQuery = '';
        searchInput.value = '';
        renderDisciplineChips();
        applyProgramFilter();
      } else {
        state.year = '';
        state.category = '';
        yearMenu.setValue('');
        applyFilterChange();
      }
      return;
    }
    if (event.target.closest('a, button, select, input')) return;
    const card = event.target.closest('[data-href]');
    if (card) ctx.navigate(card.dataset.href);
  });

  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const q = searchInput.value.trim();
    searchError.hidden = true;
    if (mode === 'curricula') {
      state.programQuery = q;
      applyProgramFilter();
      return;
    }
    const year = state.year;
    if (q) {
      if (q.length < 2) {
        searchError.textContent = 'Enter at least 2 characters to search.';
        searchError.hidden = false;
        searchInput.focus();
        return;
      }
      ctx.navigate(routeHref('fulltext', { q, year: year || undefined }));
    } else {
      ctx.navigate(routeHref('orders', { year: year || undefined }));
    }
  });

  if (mode === 'curricula') {
    syncUrl();
    void loadPrograms();
  } else {
    updateToolbar();
    if (state.year || state.category) clearBtn.hidden = false;
    syncUrl();
    loadPage({ reset: true });
  }

  return () => {
    state.destroyed = true;
    autoload.stop();
    for (const menu of menus) menu.destroy();
  };
}
