// Shared view helpers: category/year sanitizing and chip rendering.
import { CATEGORY_META, categoryLabel, formatNumber, orderCategories } from '../catalog.js';
import { routeHref } from '../router.js';
import { escapeHtml, icon } from '../ui.js';

export function resolveCategories(discovery) {
  const slugs = discovery?.categories?.length
    ? discovery.categories
    : CATEGORY_META.map((entry) => entry.slug);
  return orderCategories(slugs);
}

export function sanitizeCategory(value, categories) {
  if (!value) return '';
  return categories.includes(value) ? value : '';
}

export function sanitizeYear(value, years) {
  if (!value) return '';
  if (!/^\d{4}$/.test(String(value))) return '';
  const year = Number(value);
  if (years && Number.isFinite(years.min) && Number.isFinite(years.max)) {
    if (year < years.min || year > years.max) return '';
  }
  return String(year);
}

// The mockup highlights seven representative years; derive them from the
// discovered year range instead of hardcoding 2000–2026.
export function featuredYears(years, count = 7) {
  if (!years || !Number.isFinite(years.min) || !Number.isFinite(years.max)) return [];
  const { min, max } = years;
  const set = new Set([min, max]);
  for (const candidate of [2004, 2007, 2012, 2017, 2025]) {
    if (candidate > min && candidate < max) set.add(candidate);
  }
  let list = [...set].sort((a, b) => a - b);
  if (list.length > count) {
    const step = (list.length - 1) / (count - 1);
    list = Array.from({ length: count }, (_, i) => list[Math.round(i * step)]);
  }
  return list;
}

export function categoryChipHtml(slug, { active = false, showCount = true, count = null } = {}) {
  const countText = count !== null && count !== undefined ? ` (${formatNumber(count)})` : showCount ? ' (…)' : '';
  return `<button type="button" class="chip chip-pill${active ? ' active' : ''}" data-category="${escapeHtml(slug)}" aria-pressed="${active}">${escapeHtml(categoryLabel(slug))}<span class="chip-count">${countText}</span></button>`;
}

export function yearChipHtml(year, { active = false, count = null } = {}) {
  const countText = count !== null && count !== undefined ? ` (${formatNumber(count)})` : '';
  return `<button type="button" class="chip chip-pill year-chip${active ? ' active' : ''}" data-year="${escapeHtml(year)}" aria-pressed="${active}">${escapeHtml(year)}${countText}</button>`;
}

export function programCardHtml(item) {
  const href = routeHref('curricula', { program: item.slug });
  const status = item.status === 'extracted' ? 'PSG extracted' : 'No PSG data yet';
  return `<article class="doc-card" data-href="${escapeHtml(href)}">
    <h3 class="doc-card-title"><a href="${escapeHtml(href)}">${escapeHtml(item.name)}</a></h3>
    <p class="doc-card-meta"><span>${escapeHtml(item.discipline || 'Unclassified')}</span><span aria-hidden="true">·</span><span>${escapeHtml(status)}</span></p>
    <div class="doc-card-foot">
      <span class="doc-card-count tabular">${escapeHtml(`${item.course_count ?? 0} courses · ${item.term_count ?? 0} terms`)}</span>
      <a href="${escapeHtml(href)}" class="open-link"><span>Open</span>${icon('arrow_forward', 'btn-icon')}</a>
    </div>
  </article>`;
}

export function syncChipStates(container, attr, activeValue) {
  for (const chip of container.querySelectorAll(`[${attr}]`)) {
    const isActive = chip.getAttribute(attr) === String(activeValue ?? '');
    chip.classList.toggle('active', isActive);
    chip.setAttribute('aria-pressed', String(isActive));
  }
}

// Custom dropdown replacing native <select>: a two-line pill button
// (field label + current value) opening a positioned option list.
export function menuSelectHtml({ id, label, options, value = '', ariaLabel }) {
  const current = options.find((o) => o.value === value) || options[0];
  return `<div class="menu-select" data-menu-select="${escapeHtml(id)}">
    <button type="button" class="menu-select-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="${escapeHtml(ariaLabel || `${label}: ${current.label}`)}">
      <span class="menu-select-label">${escapeHtml(label)}</span>
      <span class="menu-select-value">${escapeHtml(current.label)}</span>
      ${icon('expand_more', 'menu-select-chevron')}
    </button>
    <div class="menu-select-panel" role="listbox" aria-label="${escapeHtml(label)}" hidden>
      ${options
        .map(
          (o) =>
            `<button type="button" role="option" class="menu-select-option" data-value="${escapeHtml(o.value)}" aria-selected="${o.value === current.value}">${escapeHtml(o.label)}</button>`,
        )
        .join('')}
    </div>
  </div>`;
}

export function mountMenuSelect(wrap, { onPick } = {}) {
  const btn = wrap.querySelector('.menu-select-btn');
  const panel = wrap.querySelector('.menu-select-panel');
  const valueEl = wrap.querySelector('.menu-select-value');
  const fieldLabel = btn.querySelector('.menu-select-label').textContent;
  const options = [...panel.querySelectorAll('[role="option"]')];

  let open = false;
  const onDocClick = (event) => {
    if (open && !wrap.contains(event.target)) setOpen(false);
  };
  const onDocKey = (event) => {
    if (event.key === 'Escape' && open) {
      setOpen(false);
      btn.focus();
    }
  };

  function setOpen(next) {
    open = next;
    panel.hidden = !next;
    btn.setAttribute('aria-expanded', String(next));
    btn.classList.toggle('is-open', next);
    if (next) {
      const selected = panel.querySelector('[aria-selected="true"]') || options[0];
      selected?.focus();
    }
  }

  function setValue(value) {
    const opt = options.find((o) => o.dataset.value === value);
    if (!opt) return;
    valueEl.textContent = opt.textContent;
    btn.setAttribute('aria-label', `${fieldLabel}: ${opt.textContent}`);
    for (const o of options) o.setAttribute('aria-selected', String(o === opt));
  }

  btn.addEventListener('click', () => setOpen(!open));
  panel.addEventListener('click', (event) => {
    const opt = event.target.closest('[role="option"]');
    if (!opt) return;
    setValue(opt.dataset.value);
    setOpen(false);
    btn.focus();
    onPick?.(opt.dataset.value);
  });
  panel.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const idx = options.indexOf(document.activeElement);
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    options[(idx + delta + options.length) % options.length]?.focus();
  });
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onDocKey);

  return {
    setValue,
    destroy() {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onDocKey);
    },
  };
}
