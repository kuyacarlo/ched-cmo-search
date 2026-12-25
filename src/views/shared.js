// Shared view helpers: category/year sanitizing and chip rendering.
import { CATEGORY_META, categoryLabel, formatNumber, orderCategories } from '../catalog.js';
import { escapeHtml } from '../ui.js';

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

export function categoryChipHtml(slug, { active = false, pill = false, showCount = true, count = null } = {}) {
  const countText = count !== null && count !== undefined ? ` (${formatNumber(count)})` : showCount ? ' (…)' : '';
  const cls = pill
    ? `chip chip-pill${active ? ' active' : ''}`
    : `chip chip-rounded${active ? ' active' : ''}`;
  return `<button type="button" class="${cls}" data-category="${escapeHtml(slug)}" aria-pressed="${active}">${escapeHtml(categoryLabel(slug))}<span class="chip-count">${countText}</span></button>`;
}

export function yearChipHtml(year, { active = false, count = null } = {}) {
  const countText = count !== null && count !== undefined ? ` (${formatNumber(count)})` : '';
  return `<button type="button" class="chip chip-rounded year-chip${active ? ' active' : ''}" data-year="${escapeHtml(year)}" aria-pressed="${active}">${escapeHtml(year)}${countText}</button>`;
}

export function syncChipStates(container, attr, activeValue) {
  for (const chip of container.querySelectorAll(`[${attr}]`)) {
    const isActive = chip.getAttribute(attr) === String(activeValue ?? '');
    chip.classList.toggle('active', isActive);
    chip.setAttribute('aria-pressed', String(isActive));
  }
}
