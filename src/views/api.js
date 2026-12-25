// Public JSON API screen with a live request explorer and reference.
import {
  categoryLabel,
  formatNumber,
  formatYearRange,
} from '../catalog.js';
import { searchUrl } from '../api.js';
import { routeHref } from '../router.js';
import {
  copyWithFeedback,
  errorMessage,
  escapeHtml,
  icon,
} from '../ui.js';
import { resolveCategories } from './shared.js';

const EXAMPLES = [
  { label: 'teacher education', q: 'teacher education', y: '2017' },
  { label: 'CMO 46 s.2012', q: 'CMO 46 s.2012', y: '2012' },
  { label: 'scholarship', q: 'scholarship', y: '' },
];

export function mountApi(root, ctx) {
  const { discovery, origin } = ctx;
  const categories = resolveCategories(discovery);
  const range = formatYearRange(discovery?.years);
  const hasParams = ['q', 'year', 'category', 'limit'].some((key) =>
    Object.prototype.hasOwnProperty.call(ctx.query, key),
  );

  const state = {
    q: hasParams ? String(ctx.query.q || '') : 'teacher education',
    year: hasParams ? String(ctx.query.year || '') : '2017',
    category: hasParams ? String(ctx.query.category || '') : '',
    limit: hasParams && ctx.query.limit ? String(ctx.query.limit) : '5',
    controller: null,
    destroyed: false,
    seq: 0,
  };
  if (!['3', '5', '10'].includes(state.limit)) state.limit = '5';

  const records = discovery ? formatNumber(discovery.records) : '…';
  const datasetCount = discovery?.datasets?.length ?? 1;

  root.innerHTML = `
    <section class="hero wrap">
      <div class="hero-pill">${icon('database')}<span>PUBLIC JSON API</span></div>
      <div class="hero-grid">
        <div class="hero-copy">
          <h1 class="display">CHED policy data, built to be reused.</h1>
          <p class="lede">Query the same source-linked CHED Memorandum Orders, category data, and full OCR text that power this archive. Read-only JSON access — no API key required.</p>
        </div>
        <div class="hero-stats">
          <div class="stat-card stat-card-2">
            <div class="stat-cell">
              <span class="stat-label">ACCESS</span>
              <span class="stat-value stat-value-md">No API key</span>
              <span class="stat-sub">Public, read-only JSON</span>
            </div>
            <div class="stat-divider" aria-hidden="true"></div>
            <div class="stat-cell">
              <span class="stat-label">DATASETS</span>
              <span class="stat-value stat-value-md tabular">${escapeHtml(String(datasetCount))} dataset${datasetCount === 1 ? '' : 's'}</span>
              <span class="stat-sub">CMO records, categories, OCR text</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="wrap api-explorer">
      <div class="section-head section-head-tight">
        <div class="section-head-copy">
          <span class="eyebrow">INTERACTIVE EXPLORER</span>
          <h2 class="headline-lg">Try a query</h2>
          <p class="section-note">Requests run against the live public endpoint on this origin. Search terms are sent in the URL.</p>
        </div>
      </div>

      <div class="api-grid">
        <form class="api-form-card" data-api-form novalidate>
          <div class="field">
            <label class="field-label" for="api-dataset-input">Dataset</label>
            <select id="api-dataset-input" class="input-control">
              <option value="cmo">CHED Memorandum Orders (${escapeHtml(records)})</option>
            </select>
          </div>

          <div class="field">
            <label class="field-label" for="api-query-input">Search query</label>
            <div class="input-with-icon">
              ${icon('search', 'input-icon')}
              <input id="api-query-input" type="text" value="${escapeHtml(state.q)}" autocomplete="off" spellcheck="false" />
            </div>
          </div>

          <div class="field-grid-2">
            <div class="field">
              <label class="field-label" for="api-year-input">Year (optional)</label>
              <input id="api-year-input" class="input-control tabular" type="text" inputmode="numeric" value="${escapeHtml(state.year)}" placeholder="e.g. 2017" />
            </div>
            <div class="field">
              <label class="field-label" for="api-limit-input">Results</label>
              <select id="api-limit-input" class="input-control">
                ${[3, 5, 10]
                  .map(
                    (n) =>
                      `<option value="${n}"${String(n) === state.limit ? ' selected' : ''}>${n} results</option>`,
                  )
                  .join('')}
              </select>
            </div>
          </div>

          <div class="field">
            <label class="field-label" for="api-category-input">Category (optional)</label>
            <select id="api-category-input" class="input-control">
              <option value="">All categories</option>
              ${categories
                .map(
                  (slug) =>
                    `<option value="${escapeHtml(slug)}"${slug === state.category ? ' selected' : ''}>${escapeHtml(categoryLabel(slug))}</option>`,
                )
                .join('')}
            </select>
          </div>

          <button type="submit" class="btn-primary btn-block">
            <span class="mono">&gt;_</span>
            <span>Send API request</span>
            ${icon('arrow_forward', 'btn-icon')}
          </button>

          <div class="example-block">
            <span class="eyebrow">TRY AN EXAMPLE</span>
            <div class="example-chips" data-api-examples>
              ${EXAMPLES.map(
                (example) =>
                  `<button type="button" class="api-example" data-example-q="${escapeHtml(example.q)}" data-example-y="${escapeHtml(example.y)}">${escapeHtml(example.label)}</button>`,
              ).join('')}
            </div>
          </div>
        </form>

        <div class="api-response-card">
          <div class="api-response-head">
            <span class="eyebrow">JSON RESPONSE</span>
            <span class="api-response-meta mono-muted tabular" data-response-meta></span>
            <button type="button" class="btn-outline btn-xs" data-copy-json>
              ${icon('content_copy', 'btn-icon')}<span data-copy-label>Copy JSON</span>
            </button>
          </div>
          <pre id="api-json-output" class="api-json tabular" tabindex="0" aria-label="JSON response">…</pre>
        </div>
      </div>
    </section>

    <section class="wrap quickstart">
      <div class="section-head section-head-tight">
        <div class="section-head-copy">
          <span class="eyebrow">QUICK START</span>
          <h2 class="headline-lg">Use it from any HTTP client</h2>
        </div>
      </div>
      <div class="snippet-grid">
        <div class="snippet-card">
          <div class="snippet-head">
            <span class="eyebrow">CURL</span>
            <button type="button" class="btn-outline btn-xs" data-copy-snippet="curl">
              <span data-copy-label>Copy</span>
            </button>
          </div>
          <pre id="curl-snippet" class="code-snippet">curl "${escapeHtml(origin)}/api/v1/search"</pre>
        </div>
        <div class="snippet-card">
          <div class="snippet-head">
            <span class="eyebrow">JAVASCRIPT</span>
            <button type="button" class="btn-outline btn-xs" data-copy-snippet="js">
              <span data-copy-label>Copy</span>
            </button>
          </div>
          <pre id="js-snippet" class="code-snippet">const res = await fetch("${escapeHtml(origin)}/api/v1/search");
const data = await res.json();</pre>
        </div>
      </div>
    </section>

    <section class="wrap reference">
      <div class="section-head section-head-tight">
        <div class="section-head-copy">
          <span class="eyebrow">REFERENCE</span>
          <h2 class="headline-lg">Endpoints and parameters</h2>
        </div>
      </div>

      <div class="reference-card">
        <div class="reference-item">
          <div class="endpoint-line">
            <span class="method-badge">GET</span>
            <code class="endpoint-path">/api/v1</code>
          </div>
          <p class="reference-desc">Discovery document: dataset details (records, year range, category slugs), limits, endpoint paths, and the disclaimer notice.</p>
        </div>

        <div class="reference-item">
          <div class="endpoint-line">
            <span class="method-badge">GET</span>
            <code class="endpoint-path">/api/v1/search</code>
          </div>
          <p class="reference-desc">Full-text and metadata search across ${escapeHtml(records)} CHED Memorandum Orders. Returns at most 10 results; there is no offset.</p>
          <dl class="param-grid">
            <div><dt>dataset</dt><dd><code>cmo</code> (the only dataset; defaults to cmo).</dd></div>
            <div><dt>q</dt><dd>Required search query, 2–500 characters. Multi-word queries match all tokens first, then fall back to any token with <code>meta.matching: "any"</code>.</dd></div>
            <div><dt>year</dt><dd>Optional four-digit series year${range ? ` within ${escapeHtml(range)}` : ''}.</dd></div>
            <div><dt>category</dt><dd>Optional policy category slug: ${categories.map((slug) => `<code>${escapeHtml(slug)}</code>`).join(', ')}.</dd></div>
            <div><dt>limit</dt><dd>Optional result count from 1 to 10 (default 5).</dd></div>
          </dl>
          <p class="reference-note">Each result item carries <code>id</code>, <code>score</code>, <code>cmo_reference</code>, <code>cmo_no</code>, <code>year</code>, <code>title</code>, <code>category</code>, <code>snippet</code>, <code>source_url</code>, <code>url</code>, and <code>pdf_url</code> when a mirrored PDF exists. <code>meta</code> reports <code>count</code> and <code>matching</code>.</p>
        </div>

        <div class="reference-item">
          <div class="endpoint-line">
            <span class="method-badge">GET</span>
            <code class="endpoint-path">/api/v1/documents</code>
          </div>
          <p class="reference-desc">Browse documents ordered newest year first.</p>
          <dl class="param-grid">
            <div><dt>year</dt><dd>Optional four-digit series year within the indexed range.</dd></div>
            <div><dt>category</dt><dd>Optional policy category slug.</dd></div>
            <div><dt>limit</dt><dd>Optional page size from 1 to 100 (default 50).</dd></div>
            <div><dt>offset</dt><dd>Optional row offset, 0 or greater (default 0).</dd></div>
          </dl>
          <p class="reference-note"><code>meta.total</code> reports the full count for the current filters; <code>meta.count</code> is the number of items in this page.</p>
        </div>

        <div class="reference-item">
          <div class="endpoint-line">
            <span class="method-badge">GET</span>
            <code class="endpoint-path">/api/v1/documents/{id}</code>
          </div>
          <p class="reference-desc">Full record for one document: metadata plus <code>markdown</code> body, <code>text_length</code>, <code>fulltext_url</code>, and <code>notice</code>.</p>
        </div>

        <div class="reference-item">
          <div class="endpoint-line">
            <span class="method-badge">GET</span>
            <code class="endpoint-path">/api/v1/fulltext/cmo/{id}</code>
            <span class="mono-muted">alias: /api/fulltext/cmo/{id}</span>
          </div>
          <p class="reference-desc">Plain-text full document as <code>{ "text": "…", "source_url": "…" }</code>.</p>
        </div>

        <div class="reference-item">
          <div class="endpoint-line">
            <span class="method-badge">GET</span>
            <code class="endpoint-path">/api/v1/odp</code>
          </div>
          <p class="reference-desc">Validated, cached wrapper around the BetterGov Open Data Portal API, with discovery at <code>/api/v1/odp</code> and routes for datasets, resources, publishers, categories, stats, and ping.</p>
        </div>

        <div class="reference-item">
          <div class="endpoint-line">
            <span class="method-badge method-badge-muted">PDF</span>
            <code class="endpoint-path">pdf_url → /cmo/{year}/{filename}.pdf</code>
          </div>
          <p class="reference-desc">When a deployment mirrors PDFs, records include <code>pdf_url</code> for the mirrored copy. Otherwise open <code>source_url</code>, the official CHED PDF on <code>legacy.ched.gov.ph</code>.</p>
        </div>
      </div>
    </section>
  `;

  const form = root.querySelector('[data-api-form]');
  const queryInput = root.querySelector('#api-query-input');
  const yearInput = root.querySelector('#api-year-input');
  const limitSelect = root.querySelector('#api-limit-input');
  const categorySelect = root.querySelector('#api-category-input');
  const jsonOut = root.querySelector('#api-json-output');
  const responseMeta = root.querySelector('[data-response-meta]');
  const curlOut = root.querySelector('#curl-snippet');
  const jsOut = root.querySelector('#js-snippet');
  const copyJsonBtn = root.querySelector('[data-copy-json]');
  const examplesEl = root.querySelector('[data-api-examples]');
  const copyButtons = root.querySelectorAll('[data-copy-snippet]');

  function currentParams() {
    return {
      q: queryInput.value.trim(),
      year: yearInput.value.trim(),
      category: categorySelect.value,
      limit: limitSelect.value,
    };
  }

  function syncUrl() {
    const { q, year, category, limit } = currentParams();
    ctx.replaceUrl(
      routeHref('api', {
        q: q || undefined,
        year: year || undefined,
        category: category || undefined,
        limit: limit !== '5' ? limit : undefined,
      }),
    );
  }

  function updateExamples() {
    const { q, year } = currentParams();
    for (const button of examplesEl.querySelectorAll('[data-example-q]')) {
      const active =
        button.dataset.exampleQ === q && (button.dataset.exampleY || '') === year;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }

  function updateSnippets(absoluteUrl) {
    curlOut.textContent = `curl "${absoluteUrl}"`;
    jsOut.textContent = `const res = await fetch("${absoluteUrl}");\nconst data = await res.json();`;
  }

  async function runQuery() {
    if (state.controller) state.controller.abort();
    const seq = ++state.seq;
    const params = currentParams();
    const relativeUrl = searchUrl(params);
    const absolute = `${origin}${relativeUrl}`;
    updateSnippets(absolute);
    updateExamples();
    syncUrl();

    const controller = new AbortController();
    state.controller = controller;
    jsonOut.textContent = '…';
    jsonOut.setAttribute('aria-busy', 'true');
    responseMeta.textContent = 'Requesting…';
    responseMeta.classList.remove('status-error');

    const started = performance.now();
    try {
      const res = await fetch(relativeUrl, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
      const elapsed = Math.max(0, Math.round(performance.now() - started));
      const text = await res.text();
      if (seq !== state.seq || state.destroyed) return;
      let display = text;
      try {
        display = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        // keep plain text response
      }
      jsonOut.textContent = display || '(empty response)';
      responseMeta.textContent = `HTTP ${res.status} · ${elapsed}ms`;
      responseMeta.classList.toggle('status-error', !res.ok);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (seq !== state.seq || state.destroyed) return;
      jsonOut.textContent = JSON.stringify(
        { error: { code: 'network_error', message: errorMessage(err) } },
        null,
        2,
      );
      responseMeta.textContent = 'Network error';
      responseMeta.classList.add('status-error');
    } finally {
      if (seq === state.seq) jsonOut.setAttribute('aria-busy', 'false');
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    runQuery();
  });

  examplesEl.addEventListener('click', (event) => {
    const button = event.target.closest('[data-example-q]');
    if (!button) return;
    queryInput.value = button.dataset.exampleQ;
    yearInput.value = button.dataset.exampleY || '';
    categorySelect.value = '';
    runQuery();
  });

  copyJsonBtn.addEventListener('click', () => {
    copyWithFeedback(copyJsonBtn, jsonOut.textContent);
  });

  for (const button of copyButtons) {
    button.addEventListener('click', () => {
      const target = button.dataset.copySnippet === 'curl' ? curlOut : jsOut;
      copyWithFeedback(button, target.textContent);
    });
  }

  runQuery();

  return () => {
    state.destroyed = true;
    if (state.controller) state.controller.abort();
  };
}
