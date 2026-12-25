// MCP server screen. Probes /mcp with a real initialize request and shows
// client setup in a hover/focus-click disclosure.
import { CATEGORY_META, formatNumber, formatYearRange } from '../catalog.js';
import { copyWithFeedback, escapeHtml, icon } from '../ui.js';

const TOOLS = [
  {
    name: 'search_cmos',
    description: (ctx) =>
      `Search ${ctx.records} CHED Memorandum Orders by keyword, series year, or policy category.`,
  },
  {
    name: 'search_ocr_text',
    description: () =>
      'Search full-text OCR across every document and return matching passages with snippets.',
  },
  {
    name: 'get_cmo',
    description: () =>
      'Fetch one Memorandum Order by id or CMO reference: metadata, full OCR text, category, and PDF link.',
  },
  {
    name: 'list_categories',
    description: (ctx) =>
      `List the ${ctx.categoryCount} CHED policy areas with issuance counts and representative CMOs.`,
  },
  {
    name: 'list_years',
    description: (ctx) =>
      `List all ${ctx.yearCount} series years (${ctx.range}) with issuance counts.`,
  },
];

export function mountMcp(root, ctx) {
  const { store, discovery, origin } = ctx;
  const serverUrl = `${origin}/mcp`;
  const years = discovery?.years || null;
  const context = {
    records: discovery ? formatNumber(discovery.records) : 'indexed',
    categoryCount: discovery?.categories?.length ?? CATEGORY_META.length,
    yearCount:
      years && Number.isFinite(years.min) && Number.isFinite(years.max)
        ? years.max - years.min + 1
        : 'indexed',
    range: formatYearRange(years) || 'the indexed years',
    rangeText:
      years && Number.isFinite(years.min) && Number.isFinite(years.max)
        ? `${years.min} to ${years.max}`
        : 'the indexed years',
  };
  const destroyed = { value: false };

  const setupClients = [
    {
      title: 'Claude Code',
      note: 'Run this command in your terminal.',
      code: `claude mcp add --transport http ched ${serverUrl}`,
    },
    {
      title: 'OpenAI Codex',
      note: 'Add to ~/.codex/config.toml.',
      code: `[mcp_servers.ched]\nurl = "${serverUrl}"`,
    },
    {
      title: 'Cursor',
      note: 'Add to .cursor/mcp.json or ~/.cursor/mcp.json.',
      code: `{\n  "mcpServers": {\n    "ched": { "url": "${serverUrl}" }\n  }\n}`,
    },
    {
      title: 'Claude.ai and Claude Desktop',
      note: 'Settings → Connectors → Add custom connector. Name it CHED Archive and paste the server URL.',
      code: null,
    },
  ];

  root.innerHTML = `
    <section class="wrap mcp-layout">
      <div class="mcp-main">
        <div class="mcp-hero hero">
          <h1 class="display">CHED Memorandum Orders MCP server</h1>
          <p class="lede">Search ${escapeHtml(context.records)} CHED Memorandum Orders and read their OCR text from any MCP-capable client. Read-only, no API key required.</p>

          <div class="status-callout" data-mcp-status role="status" aria-live="polite">
            <span class="status-callout-icon">${icon('hourglass_top')}</span>
            <div class="status-callout-body"><p>Checking <code>/mcp</code> on this deployment…</p></div>
          </div>

          <div class="server-url-card">
            <div class="server-url-head">
              <span class="field-label">Server URL</span>
              <span class="status-pill" data-mcp-badge>Checking…</span>
            </div>
            <code class="server-url-value" data-mcp-url>${escapeHtml(serverUrl)}</code>
            <button type="button" id="copy-mcp-url" class="btn-outline btn-sm" data-copy-mcp>
              ${icon('content_copy', 'btn-icon')}<span data-copy-label>Copy URL</span>
            </button>
          </div>
        </div>

        <div class="mcp-setup">
          <h2 class="headline-lg">Client setup</h2>
          <div class="setup-menu">
            <button type="button" class="btn-outline" data-setup-toggle aria-expanded="false" aria-controls="setup-popover">
              Client setup commands
            </button>
            <div id="setup-popover" class="setup-popover" data-setup-popover>
              ${setupClients
                .map(
                  (client, index) => `<div class="setup-item">
                    <h3 class="setup-title">${escapeHtml(client.title)}</h3>
                    <p class="muted-sm">${escapeHtml(client.note)}</p>
                    ${
                      client.code
                        ? `<pre class="code-snippet">${escapeHtml(client.code)}</pre>
                           <button type="button" class="btn-outline btn-xs" data-copy-setup="${index}">
                             ${icon('content_copy', 'btn-icon')}<span data-copy-label>Copy</span>
                           </button>`
                        : ''
                    }
                  </div>`,
                )
                .join('')}
            </div>
          </div>
        </div>

        <div class="ask-block">
          <h2 class="headline-lg">Example requests</h2>
          <ul class="ask-lines">
            <li>Compare undergraduate teacher education unit requirements in CMO No. 30, s. 2004 and CMO No. 74, s. 2017.</li>
            <li>List all CHED Memorandum Orders on scholarships and student services from ${escapeHtml(context.rangeText)}.</li>
            <li>Summarize the COE and COD criteria in CMO No. 26, Series of 2007.</li>
          </ul>
        </div>
      </div>

      <aside class="mcp-tools">
        <h2 class="headline-lg">Tools</h2>
        <div class="mcp-tools-list">
          ${TOOLS.map(
            (tool) => `<div class="mcp-tool-row">
              <h3 class="tool-name">${escapeHtml(tool.name)}</h3>
              <p class="tool-desc">${escapeHtml(tool.description(context))}</p>
            </div>`,
          ).join('')}
        </div>
      </aside>
    </section>
  `;

  const statusEl = root.querySelector('[data-mcp-status]');
  const badgeEl = root.querySelector('[data-mcp-badge]');
  const copyBtn = root.querySelector('[data-copy-mcp]');
  const setupMenu = root.querySelector('.setup-menu');
  const setupToggle = root.querySelector('[data-setup-toggle]');
  const setupPopover = root.querySelector('[data-setup-popover]');
  const setupButtons = root.querySelectorAll('[data-copy-setup]');

  copyBtn.addEventListener('click', () => {
    copyWithFeedback(copyBtn, serverUrl);
  });

  const codeByIndex = Object.fromEntries(
    setupClients.map((client, index) => [String(index), client.code]),
  );
  for (const button of setupButtons) {
    button.addEventListener('click', () => {
      copyWithFeedback(button, codeByIndex[button.dataset.copySetup] || '');
    });
  }

  let setupPinned = false;
  function setSetupOpen(open) {
    setupMenu.classList.toggle('is-open', open);
    setupToggle.setAttribute('aria-expanded', String(open));
  }

  setupToggle.addEventListener('click', () => {
    setupMenu.classList.remove('is-dismissed');
    setupPinned = !setupPinned;
    setSetupOpen(setupPinned);
  });
  setupMenu.addEventListener('mouseenter', () => {
    setupMenu.classList.remove('is-dismissed');
    setSetupOpen(true);
  });
  setupMenu.addEventListener('mouseleave', () => {
    setupMenu.classList.remove('is-dismissed');
    if (!setupPinned) setSetupOpen(false);
  });
  setupMenu.addEventListener('focusin', () => {
    setupMenu.classList.remove('is-dismissed');
    setSetupOpen(true);
  });
  setupMenu.addEventListener('focusout', (event) => {
    if (!setupMenu.contains(event.relatedTarget) && !setupPinned) setSetupOpen(false);
  });
  setupMenu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      setupPinned = false;
      setupMenu.classList.add('is-dismissed');
      setSetupOpen(false);
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }
  });
  document.addEventListener('click', (event) => {
    if (!setupMenu.contains(event.target)) {
      setupPinned = false;
      setSetupOpen(false);
    }
  });

  store
    .probeMcp()
    .then((probe) => {
      if (destroyed.value) return;
      if (probe.enabled) {
        badgeEl.textContent = 'Live';
        badgeEl.classList.add('status-pill-ok');
        statusEl.className = 'status-callout status-callout-ok';
        statusEl.innerHTML = `<span class="status-callout-icon">${icon('check_circle')}</span>
          <div class="status-callout-body">
            <p><strong>MCP server is live</strong> at <code>${escapeHtml(serverUrl)}</code>.</p>
          </div>`;
      } else if (!probe.reachable) {
        badgeEl.textContent = 'Status unknown';
        badgeEl.classList.add('status-pill-warn');
        statusEl.className = 'status-callout status-callout-warn';
        statusEl.innerHTML = `<span class="status-callout-icon">${icon('info')}</span>
          <div class="status-callout-body">
            <p><strong>Could not reach the MCP endpoint.</strong> ${escapeHtml(probe.detail)} The JSON API is at <a href="/api/v1" target="_blank" rel="noopener noreferrer" class="text-link-strong">/api/v1</a> and documented on the <a href="/public-api" class="text-link-strong">API page</a>.</p>
          </div>`;
      } else {
        badgeEl.textContent = 'Not enabled';
        badgeEl.classList.add('status-pill-warn');
        statusEl.className = 'status-callout status-callout-warn';
        statusEl.innerHTML = `<span class="status-callout-icon">${icon('info')}</span>
          <div class="status-callout-body">
            <p><strong>MCP is not enabled on this deployment.</strong> ${escapeHtml(probe.detail)} The JSON API at <a href="/api/v1" target="_blank" rel="noopener noreferrer" class="text-link-strong">/api/v1</a> is available and documented on the <a href="/public-api" class="text-link-strong">API page</a>.</p>
          </div>`;
      }
    })
    .catch(() => {
      if (destroyed.value) return;
      badgeEl.textContent = 'Status unknown';
      badgeEl.classList.add('status-pill-warn');
      statusEl.className = 'status-callout status-callout-warn';
      statusEl.innerHTML = `<span class="status-callout-icon">${icon('info')}</span>
        <div class="status-callout-body">
          <p><strong>Could not check the MCP endpoint.</strong> The JSON API is at <a href="/api/v1" target="_blank" rel="noopener noreferrer" class="text-link-strong">/api/v1</a> and documented on the <a href="/public-api" class="text-link-strong">API page</a>.</p>
        </div>`;
    });

  return () => {
    destroyed.value = true;
  };
}
