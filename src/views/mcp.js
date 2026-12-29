// MCP server screen. Probes /mcp with a real initialize request and shows
// client setup commands and tool reference.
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
  const { discovery, origin } = ctx;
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
      <h1 class="display mcp-title">CHED Memorandum Orders MCP server</h1>
      <p class="lede mcp-lede">Search ${escapeHtml(context.records)} CHED Memorandum Orders and read their OCR text from any MCP-capable client. Read-only, no API key required.</p>

      <div class="server-url-card">
        <div class="server-url-head">
          <span class="field-label">Server URL</span>
        </div>
        <div class="copy-field server-url-field">
          <code class="server-url-value" data-mcp-url>${escapeHtml(serverUrl)}</code>
          <button type="button" id="copy-mcp-url" class="btn-outline btn-sm copy-hover-btn" data-copy-mcp>
            ${icon('content_copy', 'btn-icon')}<span data-copy-label>Copy URL</span>
          </button>
        </div>
      </div>

      <div class="mcp-setup">
        <h2 class="headline-lg">Client setup</h2>
        <div class="setup-list">
          ${setupClients
            .map(
              (client, index) => `<div class="setup-item">
                <h3 class="setup-title">${escapeHtml(client.title)}</h3>
                <p class="muted-sm">${escapeHtml(client.note)}</p>
                ${
                  client.code
                    ? `<div class="copy-field code-field">
                         <pre class="code-snippet">${escapeHtml(client.code)}</pre>
                         <button type="button" class="btn-outline btn-xs copy-hover-btn" data-copy-setup="${index}">
                           ${icon('content_copy', 'btn-icon')}<span data-copy-label>Copy</span>
                         </button>
                       </div>`
                    : ''
                }
              </div>`,
            )
            .join('')}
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

  const copyBtn = root.querySelector('[data-copy-mcp]');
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

  return () => {};
}
