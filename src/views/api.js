// Public JSON API screen with Scalar API Reference.
import { formatNumber } from '../catalog.js';
import { escapeHtml } from '../ui.js';

let scalarLoader = null;

function loadScalar() {
  if (window.Scalar?.createApiReference) return Promise.resolve(window.Scalar);
  if (!scalarLoader) {
    scalarLoader = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/scalar-standalone.js';
      script.async = true;
      script.onload = () => {
        if (window.Scalar?.createApiReference) resolve(window.Scalar);
        else reject(new Error('Scalar did not initialize'));
      };
      script.onerror = () => reject(new Error('Scalar script failed to load'));
      document.head.appendChild(script);
    });
  }
  return scalarLoader;
}

export function mountApi(root, ctx) {
  const { discovery, origin } = ctx;
  const records = discovery ? formatNumber(discovery.records) : '…';
  const datasetCount = discovery?.datasets?.length ?? 1;
  const destroyed = { value: false };
  let instance = null;

  root.innerHTML = `
    <section class="hero wrap">
      <div class="hero-grid">
        <div class="hero-copy">
          <h1 class="display">CHED Memorandum Orders JSON API</h1>
          <p class="lede">Query source-linked CHED Memorandum Orders, categories, and full OCR text from a public read-only JSON API. No API key required.</p>
        </div>
        <div class="hero-stats">
          <div class="stat-card stat-card-2">
            <div class="stat-cell">
              <span class="stat-label">Access</span>
              <span class="stat-value stat-value-md">No API key</span>
              <span class="stat-sub">Public, read-only JSON</span>
            </div>
            <div class="stat-divider" aria-hidden="true"></div>
            <div class="stat-cell">
              <span class="stat-label">Datasets</span>
              <span class="stat-value stat-value-md tabular">${escapeHtml(String(datasetCount))} dataset${datasetCount === 1 ? '' : 's'}</span>
              <span class="stat-sub">${escapeHtml(records)} CMO records</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="wrap api-reference-section">
      <div class="api-reference-shell" data-scalar-mount>
        <p class="loading-block" role="status">Loading API reference…</p>
      </div>
    </section>
  `;

  const mountEl = root.querySelector('[data-scalar-mount]');

  loadScalar()
    .then((Scalar) => {
      if (destroyed.value) return;
      mountEl.innerHTML = '';
      instance = Scalar.createApiReference(mountEl, {
        url: `${origin}/openapi.json`,
        darkMode: document.documentElement.dataset.theme !== 'light',
        theme: 'default',
        layout: 'modern',
        showSidebar: true,
        hideDarkModeToggle: true,
      });
    })
    .catch(() => {
      if (destroyed.value) return;
      mountEl.innerHTML = `<p class="error-block" role="alert">The API reference could not load. Read the OpenAPI document directly at <a href="/openapi.json" class="text-link-strong">/openapi.json</a>.</p>`;
    });

  return () => {
    destroyed.value = true;
    try {
      instance?.destroy?.();
    } catch {
      // the router clears the view container on the next render
    }
  };
}
