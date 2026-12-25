// MCP server screen. Keeps the mockup layout, probes /mcp, and stays honest
// about whether the endpoint exists on this deployment.
import { CATEGORY_META, formatNumber, formatYearRange } from '../catalog.js';
import {
  copyWithFeedback,
  errorMessage,
  escapeHtml,
  icon,
} from '../ui.js';

const TOOLS = [
  {
    name: 'search_cmos',
    icon: 'search',
    endpoint: 'GET /api/v1/search',
    description: (ctx) =>
      `Keyword search over ${ctx.records} CHED Memorandum Orders. Filter by series year or policy category.`,
  },
  {
    name: 'search_ocr_text',
    icon: 'document_scanner',
    endpoint: 'GET /api/v1/search',
    description: () =>
      'Search inside the full-text OCR of every document to locate exact curriculum unit tables and clauses.',
  },
  {
    name: 'get_cmo',
    icon: 'description',
    endpoint: 'GET /api/v1/documents/{id}',
    description: () =>
      'Full record of one Memorandum Order: metadata, full OCR text, category, and PDF link.',
  },
  {
    name: 'list_categories',
    icon: 'category',
    endpoint: 'GET /api/v1/documents?category={slug}',
    description: (ctx) =>
      `Returns all ${ctx.categoryCount} CHED policy areas with issuance counts and representative CMOs.`,
  },
  {
    name: 'list_years',
    icon: 'calendar_month',
    endpoint: 'GET /api/v1/documents?year={year}',
    description: (ctx) =>
      `Returns chronological issuance counts across all ${ctx.yearCount} series years (${ctx.range}).`,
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
        : 'the',
    range: formatYearRange(years) || 'the indexed years',
    rangeText:
      years && Number.isFinite(years.min) && Number.isFinite(years.max)
        ? `${years.min} to ${years.max}`
        : 'the indexed years',
  };
  const destroyed = { value: false };

  root.innerHTML = `
    <section class="hero wrap">
      <div class="hero-pill"><span class="mono">&gt;_</span><span>MODEL CONTEXT PROTOCOL</span></div>
      <div class="mcp-hero">
        <h1 class="display">CHED policy research, inside your AI.</h1>
        <p class="lede">Connect Claude, Codex, Cursor, or any MCP-capable client to CHED by Karlo to search ${escapeHtml(context.records)} CHED Memorandum Orders and read OCR text from your conversation. Free, public, no API key required once the endpoint is enabled.</p>

        <div class="status-callout" data-mcp-status role="status" aria-live="polite">
          <span class="status-callout-icon">${icon('hourglass_top')}</span>
          <div class="status-callout-body"><p>Checking <code>/mcp</code> on this deployment…</p></div>
        </div>

        <div class="server-url-card">
          <div class="server-url-head">
            <span class="eyebrow">SERVER URL</span>
            <div class="server-url-actions">
              <span class="status-pill" data-mcp-badge>Checking…</span>
              <button type="button" id="copy-mcp-url" class="btn-outline btn-xs" data-copy-mcp>
                ${icon('content_copy', 'btn-icon')}<span data-copy-label>Copy URL</span>
              </button>
            </div>
          </div>
          <code class="server-url-value" data-mcp-url>${escapeHtml(serverUrl)}</code>
        </div>
      </div>
    </section>

    <section class="wrap mcp-setup">
      <div class="section-head section-head-tight">
        <div class="section-head-copy">
          <h2 class="headline-lg">Set up in your client</h2>
          <p class="section-note">Pick your tool — most take a single command or a small config entry. These configs target <code>${escapeHtml(serverUrl)}</code>; use the JSON API until the MCP endpoint is enabled.</p>
        </div>
      </div>

      <div class="setup-grid">
        <div class="setup-card">
          <h3 class="setup-title">Claude Code</h3>
          <p class="muted-sm">One command in your terminal.</p>
          <pre class="code-snippet">claude mcp add --transport http ched ${escapeHtml(serverUrl)}</pre>
        </div>

        <div class="setup-card">
          <h3 class="setup-title">Claude.ai &amp; Claude Desktop</h3>
          <p class="muted-sm">Add CHED by Karlo as a custom connector.</p>
          <ol class="setup-steps">
            <li>Open <strong>Settings → Connectors</strong></li>
            <li>Click <strong>Add custom connector</strong></li>
            <li>Name it CHED Archive and paste the server URL above</li>
          </ol>
        </div>

        <div class="setup-card">
          <h3 class="setup-title">OpenAI Codex</h3>
          <p class="muted-sm">Add to ~/.codex/config.toml.</p>
          <pre class="code-snippet">[mcp_servers.ched]
url = "${escapeHtml(serverUrl)}"</pre>
        </div>

        <div class="setup-card">
          <h3 class="setup-title">Cursor</h3>
          <p class="muted-sm">Add to .cursor/mcp.json (project) or ~/.cursor/mcp.json (global).</p>
          <pre class="code-snippet">{
  "mcpServers": {
    "ched": { "url": "${escapeHtml(serverUrl)}" }
  }
}</pre>
        </div>
      </div>
    </section>

    <section class="wrap mcp-tools">
      <div class="section-head section-head-tight">
        <div class="section-head-copy">
          <h2 class="headline-lg">What your AI can do with it</h2>
          <p class="section-note">Five tools over the ${escapeHtml(context.records)}-document CHED index. Each maps to a live JSON API endpoint today.</p>
        </div>
      </div>

      <div class="tool-grid">
        ${TOOLS.map(
          (tool, index) => `<div class="tool-cell${index === TOOLS.length - 1 ? ' tool-cell-wide' : ''}">
            ${icon(tool.icon, 'tool-icon')}
            <h3 class="tool-name">${escapeHtml(tool.name)}</h3>
            <p class="tool-desc">${escapeHtml(tool.description(context))}</p>
            <p class="tool-endpoint mono-muted">${escapeHtml(tool.endpoint)}</p>
          </div>`,
        ).join('')}
      </div>

      <div class="ask-block">
        <span class="eyebrow">TRY ASKING</span>
        <div class="ask-lines">
          <span>→ Compare undergraduate teacher education unit requirements in CMO No. 30, s. 2004 and CMO No. 74, s. 2017</span>
          <span>→ List all CHED Memorandum Orders on scholarships and student services from ${escapeHtml(context.rangeText)}</span>
          <span>→ Summarize the COE and COD criteria in CMO No. 26, Series of 2007</span>
        </div>
      </div>
    </section>
  `;

  const statusEl = root.querySelector('[data-mcp-status]');
  const badgeEl = root.querySelector('[data-mcp-badge]');
  const copyBtn = root.querySelector('[data-copy-mcp]');

  copyBtn.addEventListener('click', () => {
    copyWithFeedback(copyBtn, serverUrl);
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
            <p><strong>MCP endpoint responded.</strong> The server is reachable at <code>${escapeHtml(serverUrl)}</code> (HTTP ${escapeHtml(String(probe.status))}).</p>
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
        badgeEl.textContent = 'Not yet enabled';
        badgeEl.classList.add('status-pill-warn');
        statusEl.className = 'status-callout status-callout-warn';
        statusEl.innerHTML = `<span class="status-callout-icon">${icon('info')}</span>
          <div class="status-callout-body">
            <p><strong>MCP is not yet enabled on this deployment.</strong> ${escapeHtml(probe.detail)} The JSON API at <a href="/api/v1" target="_blank" rel="noopener noreferrer" class="text-link-strong">/api/v1</a> is live and documented on the <a href="/public-api" class="text-link-strong">API page</a>.</p>
          </div>`;
      }
    })
    .catch((err) => {
      if (destroyed.value) return;
      badgeEl.textContent = 'Status unknown';
      badgeEl.classList.add('status-pill-warn');
      statusEl.className = 'status-callout status-callout-warn';
      statusEl.innerHTML = `<span class="status-callout-icon">${icon('info')}</span>
        <div class="status-callout-body">
          <p><strong>Could not check the MCP endpoint.</strong> ${escapeHtml(errorMessage(err))} The JSON API at <a href="/api/v1" target="_blank" rel="noopener noreferrer" class="text-link-strong">/api/v1</a> is live and documented on the <a href="/public-api" class="text-link-strong">API page</a>.</p>
        </div>`;
    });

  return () => {
    destroyed.value = true;
  };
}
