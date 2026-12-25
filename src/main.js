// App entry: shell, theme, mobile nav, routing, and view mounting.
import { createApi } from './api.js';
import { formatNumber, formatYearRange } from './catalog.js';
import { NAV_ITEMS, matchRoute, navItemFor, parseQuery } from './router.js';
import { createStore } from './store.js';
import { icon, loadingBlock } from './ui.js';
import { mountApi } from './views/api.js';
import { mountCategories } from './views/categories.js';
import { mountFulltext } from './views/fulltext.js';
import { mountHome } from './views/home.js';
import { mountMcp } from './views/mcp.js';
import { mountNotFound } from './views/not-found.js';
import { mountOrders } from './views/orders.js';
import { mountYears } from './views/years.js';

const VIEWS = {
  home: mountHome,
  orders: mountOrders,
  categories: mountCategories,
  years: mountYears,
  fulltext: mountFulltext,
  api: mountApi,
  mcp: mountMcp,
  'not-found': mountNotFound,
};

const TITLES = {
  home: 'CHED — Memorandum Orders, Searchable & Free',
  orders: 'CHED — Memorandum Orders & Reader',
  categories: 'CHED — Policy Categories',
  years: 'CHED — Year Index',
  fulltext: 'CHED — Full-Text OCR Search',
  api: 'CHED — Public JSON API',
  mcp: 'CHED — MCP for AI Clients',
  'not-found': 'CHED — Page not found',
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
  return `
    <div class="page">
      <a class="skip-link" href="#main">Skip to content</a>

      <div class="disclaimer">
        <div class="wrap disclaimer-inner">
          <div class="disclaimer-left">
            <span class="disclaimer-strong">Independent project — not official</span>
            <span class="disclaimer-sep" aria-hidden="true">•</span>
            <span class="disclaimer-long">CHED by Karlo is an independent higher education policy research service, not a government website.</span>
          </div>
          <div class="disclaimer-links">
            <a href="https://legacy.ched.gov.ph/" target="_blank" rel="noopener noreferrer">legacy.ched.gov.ph source</a>
            <a href="https://legacy.ched.gov.ph/" target="_blank" rel="noopener noreferrer">Official PDF archive</a>
          </div>
        </div>
      </div>

      <header class="site-header">
        <div class="wrap header-inner">
          <div class="header-left">
            <a class="brand" href="/" aria-label="CHED by Karlo — home">
              <span class="brand-mark">${icon('account_balance')}</span>
              <span class="brand-name">CHED</span>
              <span class="brand-sub">by Karlo</span>
              <span class="beta-pill">BETA</span>
            </a>
            <nav class="main-nav" aria-label="Primary">
              ${navLinks('nav-link')}
            </nav>
          </div>
          <div class="header-actions">
            <a class="cta-pill" href="https://legacy.ched.gov.ph/" target="_blank" rel="noopener noreferrer">
              <span>Source records</span>${icon('north_east', 'btn-icon')}
            </a>
            <button type="button" class="icon-btn" data-theme-toggle aria-label="Switch to light theme" aria-pressed="false">
              <span class="material-symbols-outlined" data-theme-icon aria-hidden="true">dark_mode</span>
            </button>
            <button type="button" class="icon-btn mobile-menu-btn" data-menu-toggle aria-label="Open menu" aria-expanded="false" aria-controls="mobile-nav">
              <span class="material-symbols-outlined" data-menu-icon aria-hidden="true">menu</span>
            </button>
          </div>
        </div>
        <nav id="mobile-nav" class="mobile-nav" aria-label="Mobile primary" hidden>
          <div class="wrap mobile-nav-inner">
            ${navLinks('mobile-nav-link')}
            <a class="mobile-nav-source" href="https://legacy.ched.gov.ph/" target="_blank" rel="noopener noreferrer">
              <span>Source records</span>${icon('north_east', 'btn-icon')}
            </a>
          </div>
        </nav>
      </header>

      <main id="main" class="main" tabindex="-1"></main>

      <footer class="site-footer">
        <div class="wrap footer-inner">
          <div class="footer-left">
            <span class="footer-brand">CHED</span>
            <span data-footer-line>by Karlo · independent higher education policy research</span>
          </div>
          <span>Sourced from legacy.ched.gov.ph · Released to the Public Domain</span>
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
  if (iconEl) iconEl.textContent = next === 'dark' ? 'dark_mode' : 'light_mode';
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
  if (iconEl) iconEl.textContent = open ? 'close' : 'menu';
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
    if (!event.target.closest('.site-header')) closeMenu();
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
    line.textContent = 'by Karlo · independent higher education policy research';
    return;
  }
  const range = formatYearRange(discovery.years);
  line.textContent = `by Karlo · ${formatNumber(discovery.records)} Memorandum Orders${range ? ` (${range})` : ''} · ${discovery.categories.length} policy areas`;
}

function updateNav(routeName) {
  const active = navItemFor(routeName)?.name || null;
  for (const link of document.querySelectorAll('[data-nav-name]')) {
    const isActive = link.dataset.navName === active;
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

  const route = matchRoute(window.location.pathname);
  const query = parseQuery(window.location.search);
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
