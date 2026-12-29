// App entry: shell, theme, mobile nav, routing, and view mounting.
import { createApi } from './api.js';
import { formatNumber, formatYearRange } from './catalog.js';
import { NAV_ITEMS, SECONDARY_NAV_ITEMS, matchRoute, navItemFor, parseQuery, routeHref } from './router.js';
import { createStore } from './store.js';
import { icon, loadingBlock } from './ui.js';
import { mountApi } from './views/api.js';
import { mountCategories } from './views/categories.js';
import { mountCurricula } from './views/curricula.js';
import { mountFulltext } from './views/fulltext.js';
import { mountHome } from './views/home.js';
import { mountMcp } from './views/mcp.js';
import { mountMemo } from './views/memo.js';
import { mountNotFound } from './views/not-found.js';
import { mountYears } from './views/years.js';

const VIEWS = {
  home: mountHome,
  memo: mountMemo,
  categories: mountCategories,
  years: mountYears,
  fulltext: mountFulltext,
  curricula: mountCurricula,
  api: mountApi,
  mcp: mountMcp,
  'not-found': mountNotFound,
};

const TITLES = {
  home: 'Kurso Index — CHED Memorandum Orders, Searchable & Free',
  memo: 'Kurso Index — CHED Memorandum Order',
  categories: 'Kurso Index — CHED Policy Categories',
  years: 'Kurso Index — CHED Year Index',
  fulltext: 'Kurso Index — CHED Full-Text OCR Search',
  curricula: 'Kurso Index — CHED Curricula & Course Requirements',
  api: 'Kurso Index — Public JSON API',
  mcp: 'Kurso Index — MCP for AI Clients',
  'not-found': 'Kurso Index — Page not found',
};

const THEME_KEY = 'ched-cmo-theme';
const app = document.getElementById('app');
const origin = window.location.origin;
const api = createApi({ origin });
const store = createStore(api);

let cleanup = null;

function shellHtml() {
  const navLinks = (className) =>
    NAV_ITEMS.map(
      (item) =>
        `<a class="${className}" href="${item.href}" data-nav-name="${item.name}">${item.label}</a>`,
    ).join('');
  const secondaryLinks = (className, { skipPrimary = false } = {}) =>
    SECONDARY_NAV_ITEMS.filter(
      (item) => !skipPrimary || !NAV_ITEMS.some((nav) => nav.href === item.href),
    )
      .map(
        (item) =>
          `<a class="${className}" href="${item.href}" data-secondary-nav-name="${item.name}">${item.label}</a>`,
      )
      .join('');
  return `
    <div class="page">
      <a class="skip-link" href="#main">Skip to content</a>

      <div class="disclaimer">
<div class="wrap disclaimer-inner">
  <span class="disclaimer-lead">
    <span class="disclaimer-strong">Independent project — not official</span>
    <span class="disclaimer-dot" aria-hidden="true">•</span>
    <span>Kurso Index is an independent higher education policy research service, not a government website.</span>
  </span>
  <span class="disclaimer-sources">
    <a href="https://legacy.ched.gov.ph/" target="_blank" rel="noopener noreferrer">legacy.ched.gov.ph</a>
    <span aria-hidden="true">·</span>
    <a href="https://ched.e.gov.ph/" target="_blank" rel="noopener noreferrer">ched.e.gov.ph</a>
  </span>
</div>
      </div>

      <header class="site-header">
        <div class="wrap header-inner">
          <div class="header-left">
            <a class="brand" href="/" aria-label="Kurso Index — home">
              <span class="brand-icon">${icon('account_balance')}</span>
              <span class="brand-name">Kurso Index</span>
            </a>
            <nav class="main-nav" aria-label="Primary">
              ${navLinks('nav-link')}
            </nav>
          </div>
          <div class="header-actions">
            <button type="button" class="icon-btn" data-theme-toggle aria-label="Switch to light theme" aria-pressed="false">
              <span data-theme-icon>${icon('dark_mode')}</span>
            </button>
            <a class="cta-pill" href="https://legacy.ched.gov.ph/" target="_blank" rel="noopener noreferrer">
              <span>Source records</span>${icon('north_east', 'btn-icon')}
            </a>
            <button type="button" class="icon-btn menu-btn" data-menu-toggle aria-label="Open menu" aria-expanded="false" aria-controls="mobile-nav">
              <span data-menu-icon>${icon('menu')}</span>
            </button>
          </div>
        </div>
        <nav id="mobile-nav" class="mobile-nav" aria-label="Mobile primary" hidden>
          <div class="wrap mobile-nav-inner">
            ${navLinks('mobile-nav-link')}
            <div class="mobile-nav-divider" aria-hidden="true"></div>
            <span class="mobile-nav-section-label">Developers</span>
            ${secondaryLinks('mobile-nav-link mobile-nav-link-secondary', { skipPrimary: true })}
            <a class="mobile-nav-source" href="https://legacy.ched.gov.ph/" target="_blank" rel="noopener noreferrer">
              <span>Source records</span>${icon('north_east', 'btn-icon')}
            </a>
          </div>
        </nav>
      </header>

      <main id="main" class="main" tabindex="-1"></main>

      <footer class="site-footer">
        <div class="wrap footer-inner">
          <div class="footer-top">
            <div class="footer-left">
              <span class="footer-brand">Kurso Index</span>
              <span>independent higher education policy research</span>
            </div>
            <div class="footer-col">
              <span class="footer-col-label">Browse</span>
              <a href="/">Memorandum Orders</a>
              <a href="/?dataset=curricula">Program Curricula</a>
              <a href="/categories">Categories</a>
              <a href="/year-index">Year Index</a>
            </div>
            <nav class="footer-dev-nav" aria-label="Developer resources">
              <span class="footer-dev-label">Developers</span>
              ${secondaryLinks('footer-dev-link')}
            </nav>
          </div>
        </div>
      </footer>
    </div>
  `;
}

function renderShell() {
  app.innerHTML = shellHtml();
}

// --- Theme ---
function applyTheme(theme) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  const toggle = document.querySelector('[data-theme-toggle]');
  const iconEl = document.querySelector('[data-theme-icon]');
  if (toggle) {
    const label = next === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
    toggle.setAttribute('aria-label', label);
    toggle.setAttribute('title', label);
    toggle.setAttribute('aria-pressed', String(next === 'light'));
  }
  if (iconEl) iconEl.innerHTML = icon(next === 'dark' ? 'dark_mode' : 'light_mode');
}

function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem(THEME_KEY);
  } catch {
    saved = null;
  }
  applyTheme(saved || 'dark');
  document.querySelector('[data-theme-toggle]')?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    applyTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // storage unavailable; theme still applies for this page
    }
  });
}

// --- Mobile menu ---
function setMenuOpen(open) {
  const nav = document.getElementById('mobile-nav');
  const toggle = document.querySelector('[data-menu-toggle]');
  const iconEl = document.querySelector('[data-menu-icon]');
  if (!nav || !toggle) return;
  nav.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  if (iconEl) iconEl.innerHTML = icon(open ? 'close' : 'menu');
}

function closeMenu() {
  setMenuOpen(false);
}

function initMenu() {
  document.querySelector('[data-menu-toggle]')?.addEventListener('click', () => {
    const nav = document.getElementById('mobile-nav');
    setMenuOpen(nav?.hidden !== false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeMenu();
  });
  document.addEventListener('click', (event) => {
    const nav = document.getElementById('mobile-nav');
    if (!nav || nav.hidden) return;
    const withinHeader = event
      .composedPath()
      .some((node) => node instanceof Element && node.classList.contains('site-header'));
    if (!withinHeader) closeMenu();
  });
  window.addEventListener('resize', () => {
    if (window.innerWidth >= 1024) closeMenu();
  });
}

// --- Discovery / footer ---
function updateFooter() {
  const discovery = store.peekDiscovery();
  const line = document.querySelector('[data-footer-line]');
  if (!line) return;
  if (!discovery) {
    line.textContent = 'independent higher education policy research';
    return;
  }
  const range = formatYearRange(discovery.years);
  line.textContent = `${formatNumber(discovery.records)} Memorandum Orders${range ? ` (${range})` : ''} · ${discovery.categories.length} policy areas`;
}

function updateNav(routeName) {
  const active = navItemFor(routeName)?.name || null;
  for (const link of document.querySelectorAll('[data-nav-name]')) {
    const isActive = link.dataset.navName === active;
    link.classList.toggle('active', isActive);
    if (isActive) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const secondaryActive = SECONDARY_NAV_ITEMS.find((item) => item.matches.includes(routeName))?.name || null;
  for (const link of document.querySelectorAll('[data-secondary-nav-name]')) {
    const isActive = link.dataset.secondaryNavName === secondaryActive;
    link.classList.toggle('active', isActive);
    if (isActive) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

// --- Routing ---
function navigate(href, { replace = false } = {}) {
  const url = new URL(href, origin);
  const target = `${url.pathname}${url.search}${url.hash}`;
  if (replace) history.replaceState(null, '', target);
  else history.pushState(null, '', target);
  closeMenu();
  window.scrollTo(0, 0);
  renderRoute();
}

function renderRoute() {
  if (cleanup) {
    try {
      cleanup();
    } catch (err) {
      console.error(err);
    }
    cleanup = null;
  }

  let query = parseQuery(window.location.search);
  if (
    window.location.pathname === '/memorandum-orders' ||
    window.location.pathname === '/memorandum-orders/'
  ) {
    const legacy = query.id
      ? `/cmo/${encodeURIComponent(query.id)}`
      : routeHref('home', {
          year: query.year || undefined,
          category: query.category || undefined,
          sort: query.sort || undefined,
        });
    history.replaceState(null, '', legacy);
    query = parseQuery(window.location.search);
  }
  const route = matchRoute(window.location.pathname);
  const main = document.getElementById('main');
  main.innerHTML = '';
  updateNav(route.name);
  document.title = TITLES[route.name] || TITLES['not-found'];
  closeMenu();

  const ctx = {
    api,
    store,
    origin,
    discovery: store.peekDiscovery(),
    route,
    query,
    params: route.params,
    navigate,
    replaceUrl: (href) => history.replaceState(null, '', href),
    pushUrl: (href) => history.pushState(null, '', href),
    reloadDiscovery: async () => {
      try {
        await store.getDiscovery();
      } catch {
        // surface via the view's unchanged error state
      }
      updateFooter();
      renderRoute();
    },
  };

  const mount = VIEWS[route.name] || mountNotFound;
  cleanup = mount(main, ctx) || null;
}

function handleLinkClick(event) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }
  const anchor = event.target.closest?.('a[href]');
  if (!anchor) return;
  const target = anchor.getAttribute('target');
  if (target && target !== '_self') return;
  if (anchor.hasAttribute('download')) return;
  const href = anchor.getAttribute('href');
  if (!href || !href.startsWith('/') || href.startsWith('//')) return;
  const path = href.split(/[?#]/)[0];
  if (path.startsWith('/api/') || path.startsWith('/api')) return;
  // Let the browser handle direct raw file links (.pdf, .md) without SPA routing.
  if (/\.(?:pdf|md)$/i.test(path)) return;
  // Mirrored PDFs live under /cmo/<year>/<file>.pdf; the /cmo/:id alias is a
  // single path segment. Leave files and multi-segment paths to the browser.
  if (path.startsWith('/cmo/') && (href.endsWith('.pdf') || path.split('/').length > 3)) return;
  event.preventDefault();
  navigate(href);
}

async function boot() {
  renderShell();
  initTheme();
  initMenu();
  document.addEventListener('click', handleLinkClick);
  window.addEventListener('popstate', () => renderRoute());
  document.getElementById('main').innerHTML = loadingBlock('Loading CHED Memorandum Orders…');
  try {
    await store.getDiscovery();
  } catch (err) {
    console.warn('Discovery metadata unavailable:', err?.message || err);
  }
  updateFooter();
  renderRoute();
}

boot();
