// Home & Browse screen.
import {
  categoryLabel,
  formatNumber,
  formatUpdated,
  formatYearRange,
  memoPath,
  seriesYears,
} from '../catalog.js';
import { routeHref } from '../router.js';
import { emptyBlock, errorBlock, errorMessage, escapeHtml, icon, loadingBlock } from '../ui.js';
import {
  programCardHtml,
  resolveCategories,
  sanitizeCategory,
  sanitizeYear,
  syncChipStates,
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

  root.innerHTML = `
    <section class="hero wrap">
      <div class="hero-grid">
        <div class="hero-copy">
          <h1 class="display">CHED Memorandum and Commission Orders${years ? `, ${escapeHtml(formatYearRange(years))}` : ''}</h1>
        </div>
        <div class="hero-stats">
          <div class="stat-card stat-card-3">
            <div class="stat-cell">
              <span class="stat-meta"><span class="stat-label">Indexed issuances</span><span class="stat-sub">${escapeHtml(formatYearRange(years) || '—')}</span></span>
              <span class="stat-value tabular">${escapeHtml(formatNumber(discovery?.records ?? null))}</span>
            </div>
            <div class="stat-cell">
              <span class="stat-meta"><span class="stat-label">Categories</span><span class="stat-sub">policy areas</span></span>
              <span class="stat-value tabular">${escapeHtml(String(categories.length || '—'))}</span>
            </div>
            <div class="stat-cell">
              <span class="stat-meta"><span class="stat-label">Index updated</span></span>
              <span class="stat-value stat-value-sm">${escapeHtml(formatUpdated(discovery?.updatedAt) || '—')}</span>
            </div>
          </div>
        </div>
      </div>
    </section>


    <section class="wrap home-library">
      <div class="section-head">
        <div class="section-head-copy">
          <h2 class="headline-lg">Browse CHED resources</h2>
        </div>
      </div>

      <div class="toolbar">
        <div class="segmented" role="group" aria-label="Browse mode">
          <a href="/" class="seg${mode === 'orders' ? ' active' : ''}"${mode === 'orders' ? ' aria-current="page"' : ''}>Memorandum Orders</a>
          <a href="/?dataset=curricula" class="seg${mode === 'curricula' ? ' active' : ''}"${mode === 'curricula' ? ' aria-current="page"' : ''}>Program Curriculums</a>
        </div>
        <label class="toolbar-query" data-toolbar-search>
          ${icon('search', 'input-icon')}
          <input type="search" autocomplete="off" placeholder='${mode === 'curricula' ? 'Filter programs by name, discipline, alias…' : 'Full-text search orders — CMO no., title, topic…'}' aria-label='${mode === 'curricula' ? 'Filter program curricula' : 'Full-text search memorandum orders'}' />
        </label>
        ${mode === 'orders'
          ? `
        <div class="toolbar-sortgroup">
          <div class="toolbar-combo" data-year-combo>
            <button type="button" class="toolbar-combo-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="Year: ${state.year || 'Any year'}">
              <span class="toolbar-combo-label">Year</span>
              <span class="toolbar-combo-value">${state.year || 'Any year'}</span>
              ${icon('expand_more', 'menu-select-chevron')}
            </button>
            <div class="toolbar-combo-panel" role="listbox" aria-label="Filter by year" hidden>
              <input class="toolbar-combo-filter" type="text" placeholder="Type to filter years" aria-label="Filter years" />
              <div class="toolbar-combo-options" role="presentation">
                <button type="button" role="option" class="toolbar-combo-option" data-value="" aria-selected="${!state.year}">Any year</button>
                ${allYears
                  .map(
                    (y) =>
                      '<button type="button" role="option" class="toolbar-combo-option" data-value="' +
                      y +
                      '" aria-selected="' +
                      (String(y) === String(state.year)) +
                      '">' +
                      y +
                      '</button>',
                  )
                  .join('')}
              </div>
            </div>
          </div>
          <div class="toolbar-combo" data-sort-combo>
            <button type="button" class="toolbar-combo-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="Sort: ${state.sort === 'oldest' ? 'Oldest first' : 'Newest first'}">
              <span class="toolbar-combo-label">Sort</span>
              <span class="toolbar-combo-value">${state.sort === 'oldest' ? 'Oldest first' : 'Newest first'}</span>
              ${icon('expand_more', 'menu-select-chevron')}
            </button>
            <div class="toolbar-combo-panel" role="listbox" aria-label="Sort" hidden>
              <button type="button" role="option" class="toolbar-combo-option" data-value="newest" aria-selected="${state.sort !== 'oldest'}">Newest first</button>
              <button type="button" role="option" class="toolbar-combo-option" data-value="oldest" aria-selected="${state.sort === 'oldest'}">Oldest first</button>
            </div>
          </div>
        </div>
        `
          : ''}
      </div>

      <div class="filter-panel">
        ${mode === 'orders'
          ? `
        <div class="filter-row">
          <div class="segmented cat-segmented" data-cat-chips>
            ${categories
              .map(
                (slug) =>
                  `<button type="button" class="seg${slug === state.category ? ' active' : ''}" data-category="${escapeHtml(slug)}" aria-pressed="${slug === state.category}">${escapeHtml(categoryLabel(slug))}</button>`,
              )
              .join('')}
          </div>
        </div>
        `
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
        ${mode === 'curricula' ? '<a href="/curricula" class="text-link-strong">Open curriculum library</a>' : ''}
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
  const catChipsEl = root.querySelector('[data-cat-chips]');
  const disciplineChipsEl = root.querySelector('[data-discipline-chips]');
  const liveStatus = root.querySelector('[data-live-status]');
  const toolbarSearch = root.querySelector('[data-toolbar-search] input');
  const yearCombo = root.querySelector('[data-year-combo]');
  const sortCombo = root.querySelector('[data-sort-combo]');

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
    const href = memoPath(doc);
    const categoryHref = routeHref('home', { category: doc.category || undefined });
    return `<article class="doc-card" data-href="${escapeHtml(href)}">
      <h3 class="doc-card-title"><a href="${escapeHtml(href)}" class="doc-title-link-quiet">${escapeHtml(doc.title)}</a></h3>
      <p class="doc-card-meta">
        <span class="tabular">${escapeHtml(doc.cmoReference)}</span>
      </p>
      <div class="doc-card-foot">
        <a class="cat-chip" href="${escapeHtml(categoryHref)}">${escapeHtml(categoryLabel(doc.category))}</a>
        <a href="${escapeHtml(href)}" class="open-link open-link-icon" aria-label="Open memorandum order">${icon('arrow_forward', 'btn-icon')}</a>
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

  function syncYearCombo() {
    if (!yearCombo) return;
    const label = state.year || 'Any year';
    yearCombo.querySelector('.toolbar-combo-value').textContent = label;
    yearCombo.querySelector('.toolbar-combo-btn').setAttribute('aria-label', `Year: ${label}`);
    for (const option of yearCombo.querySelectorAll('.toolbar-combo-option')) {
      option.setAttribute('aria-selected', String(option.dataset.value === String(state.year || '')));
    }
  }

  function applyFilterChange() {
    syncChipStates(catChipsEl, 'data-category', state.category);
    syncYearCombo();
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
      cardsEl.innerHTML = errorBlock(`Could not load program curricula: ${errorMessage(state.programsError)}`, { retry: true });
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
    catChipsEl.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-category]');
      if (!chip) return;
      const value = chip.dataset.category;
      state.category = state.category === value ? '' : value;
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
  }

  if (toolbarSearch) {
    toolbarSearch.addEventListener('input', (event) => {
      if (mode !== 'curricula') return;
      state.programQuery = event.currentTarget.value;
      applyProgramFilter();
    });
    toolbarSearch.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const q = toolbarSearch.value.trim();
      if (mode === 'curricula') {
        state.programQuery = q;
        applyProgramFilter();
        return;
      }
      if (q) {
        ctx.navigate(
          routeHref('fulltext', {
            q,
            year: state.year || undefined,
            category: state.category || undefined,
          }),
        );
      } else {
        syncUrl();
      }
    });
    if (mode === 'curricula' && state.programQuery) toolbarSearch.value = state.programQuery;
  }

  const comboCleanups = [];
  function setupToolbarCombo(comboEl, onPick) {
    if (!comboEl) return;
    const comboBtn = comboEl.querySelector('.toolbar-combo-btn');
    const comboPanel = comboEl.querySelector('.toolbar-combo-panel');
    const comboFilter = comboEl.querySelector('.toolbar-combo-filter');
    const comboOptions = [...comboEl.querySelectorAll('.toolbar-combo-option')];

    const visibleOptions = () => comboOptions.filter((option) => !option.hidden);
    const focusOption = (direction) => {
      const visible = visibleOptions();
      if (!visible.length) return;
      const index = visible.indexOf(document.activeElement);
      const next = index === -1 ? (direction > 0 ? 0 : visible.length - 1) : (index + direction + visible.length) % visible.length;
      visible[next].focus();
    };
    const setComboOpen = (open) => {
      comboPanel.hidden = !open;
      comboBtn.setAttribute('aria-expanded', String(open));
      if (open) {
        if (comboFilter) {
          comboFilter.focus();
        } else {
          const selected = comboOptions.find((option) => option.getAttribute('aria-selected') === 'true') || comboOptions[0];
          selected?.focus();
        }
      }
    };
    const closeCombo = () => {
      setComboOpen(false);
      comboBtn.focus();
    };
    comboBtn.addEventListener('click', () => setComboOpen(comboPanel.hidden));
    comboBtn.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setComboOpen(true);
      }
    });
    const onComboKeydown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeCombo();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        focusOption(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        focusOption(-1);
      }
    };
    if (comboFilter) comboFilter.addEventListener('keydown', onComboKeydown);
    comboPanel.addEventListener('keydown', onComboKeydown);
    if (comboFilter) {
      comboFilter.addEventListener('input', () => {
        const q = comboFilter.value.trim().toLowerCase();
        for (const option of comboOptions) {
          option.hidden = Boolean(q) && !option.textContent.toLowerCase().includes(q);
        }
      });
    }
    comboPanel.addEventListener('click', (event) => {
      const option = event.target.closest('.toolbar-combo-option');
      if (!option) return;
      onPick(option);
      if (comboFilter) {
        comboFilter.value = '';
        for (const o of comboOptions) o.hidden = false;
      }
      setComboOpen(false);
    });
    const outsideClick = (event) => {
      if (!comboPanel.hidden && !comboEl.contains(event.target)) setComboOpen(false);
    };
    document.addEventListener('click', outsideClick);
    comboCleanups.push(() => document.removeEventListener('click', outsideClick));
  }

  function syncSortCombo() {
    if (!sortCombo) return;
    const label = state.sort === 'oldest' ? 'Oldest first' : 'Newest first';
    sortCombo.querySelector('.toolbar-combo-value').textContent = label;
    sortCombo.querySelector('.toolbar-combo-btn').setAttribute('aria-label', `Sort: ${label}`);
    for (const option of sortCombo.querySelectorAll('.toolbar-combo-option')) {
      option.setAttribute('aria-selected', String(option.dataset.value === state.sort));
    }
  }

  setupToolbarCombo(yearCombo, (option) => {
    state.year = option.dataset.value;
    applyFilterChange();
  });
  setupToolbarCombo(sortCombo, (option) => {
    state.sort = option.dataset.value === 'oldest' ? 'oldest' : 'newest';
    syncSortCombo();
    syncUrl();
    loadPage({ reset: true });
  });

  clearBtn.addEventListener('click', () => {
    if (mode === 'curricula') {
      state.discipline = '';
      state.programQuery = '';
      if (toolbarSearch) toolbarSearch.value = '';
      renderDisciplineChips();
      applyProgramFilter();
      return;
    }
    state.year = '';
    state.category = '';
    applyFilterChange();
  });

  if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', () => {
      if (!state.loading) loadPage();
    });
  }

  cardsEl.addEventListener('click', (event) => {
    if (mode === 'curricula' && event.target.closest('[data-retry]')) {
      state.programsError = null;
      state.programs = null;
      renderPrograms();
      void loadPrograms();
      return;
    }
    if (mode === 'orders' && event.target.closest('[data-retry]')) {
      loadPage({ reset: state.items.length === 0 });
      return;
    }
    if (event.target.closest('[data-clear-empty]')) {
      if (mode === 'curricula') {
        state.discipline = '';
        state.programQuery = '';
        if (toolbarSearch) toolbarSearch.value = '';
        renderDisciplineChips();
        applyProgramFilter();
      } else {
        state.year = '';
        state.category = '';
        applyFilterChange();
      }
      return;
    }
    if (event.target.closest('a, button, select, input')) return;
    const card = event.target.closest('[data-href]');
    if (card) ctx.navigate(card.dataset.href);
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
    for (const cleanup of comboCleanups) cleanup();
  };
}
