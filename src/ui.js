// Small DOM/presentation helpers shared by the views.
import { escapeHtml } from './markdown.js';

export { escapeHtml };

export function icon(name, className = '') {
  return `<span class="material-symbols-outlined${className ? ` ${className}` : ''}" aria-hidden="true">${name}</span>`;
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
    area.style.top = '-9999px';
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
