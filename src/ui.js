// Small DOM/presentation helpers shared by the views.
import { escapeHtml } from './markdown.js';

export { escapeHtml };

// Plain inline stroke icons. No icon font, no tinted tiles.
const ICONS = {
  account_balance: '<path d="M3 21h18M4 10h16M5 10l7-6 7 6M6 10v8M10 10v8M14 10v8M18 10v8"/>',
  arrow_back: '<path d="M19 12H5m7-7-7 7 7 7"/>',
  arrow_forward: '<path d="M5 12h14m-7-7 7 7-7 7"/>',
  calendar_month: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18M8 15h.01M12 15h.01M16 15h.01"/>',
  calendar_today: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
  category: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  check_circle: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  content_copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  dark_mode: '<path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
  description: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6M8 13h8M8 17h6"/>',
  document_scanner: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 9h10M7 12h10M7 15h7"/>',
  error: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>',
  expand_more: '<path d="m6 9 6 6 6-6"/>',
  hourglass_top: '<path d="M6 3h12M6 21h12M7 3c0 4 5 5 5 9s-5 5-5 9M17 3c0 4-5 5-5 9s5 5 5 9"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  library_books: '<path d="M4 5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 1-2-2Z"/><path d="M8 3v18M12 7h4M12 11h4"/>',
  light_mode: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  manage_search: '<path d="M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM15 15l5 5M7 10h6M7 13h4"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  north_east: '<path d="M7 17 17 7M8 7h9v9"/>',
  progress_activity: '<path d="M12 3a9 9 0 1 0 9 9"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  verified: '<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6Z"/><path d="m9 12 2 2 4-4"/>',
};

export function icon(name, className = '') {
  const body = ICONS[name] || '';
  return `<svg class="icon${className ? ` ${className}` : ''}" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

export function errorMessage(err) {
  if (!err) return 'Something went wrong.';
  if (typeof err.message === 'string' && err.message) return err.message;
  return 'Something went wrong.';
}

export function loadingBlock(text = 'Loading…') {
  return `<div class="loading-block" role="status">${icon('progress_activity', 'spin')}<span>${escapeHtml(text)}</span></div>`;
}

export function errorBlock(message, { retry = false } = {}) {
  return `<div class="error-block" role="alert">
    ${icon('error', 'error-icon')}
    <div class="error-block-body">
      <p>${escapeHtml(message)}</p>
      ${retry ? '<button type="button" class="btn-outline btn-xs" data-retry>Try again</button>' : ''}
    </div>
  </div>`;
}

export function emptyBlock(html) {
  return `<div class="empty-block">${html}</div>`;
}

const labelTimers = new WeakMap();

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the textarea fallback
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-200vw';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
    area.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

function flashButtonLabel(button, text, defaultLabel) {
  const label = button.querySelector('[data-copy-label]') || button;
  const original = defaultLabel ?? label.dataset.defaultLabel ?? label.textContent;
  label.dataset.defaultLabel = original;
  const existing = labelTimers.get(label);
  if (existing) clearTimeout(existing);
  label.textContent = text;
  const timer = setTimeout(() => {
    label.textContent = original;
    labelTimers.delete(label);
  }, 1500);
  labelTimers.set(label, timer);
}

export async function copyWithFeedback(button, text, { done = 'Copied', fail = 'Copy failed' } = {}) {
  const ok = await copyToClipboard(text);
  flashButtonLabel(button, ok ? done : fail);
  return ok;
}

export function formatScore(score) {
  if (!Number.isFinite(score)) return '';
  return score.toFixed(2);
}

export function hostLabel(url) {
  try {
    return new URL(url).host;
  } catch {
    return url || '';
  }
}
