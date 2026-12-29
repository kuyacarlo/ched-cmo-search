// Reproducible MCP token-efficiency eval against the real CMO SQLite corpus.
// Compares current MCP response sizes against the recorded pre-optimization
// baseline and verifies the >=75% session reduction gate plus prefix-cache
// stability and single-encoding invariants.
import assert from 'node:assert/strict';
import { openCorpus } from '../backend/src/sqlite-corpus.mjs';
import { createMcpHandler } from '../backend/src/mcp.mjs';

const BASELINE = {
  tools_list: 2740,
  search_cmos: 8286,
  list_categories: 20952,
  list_years: 2454,
  get_cmo_avg_top5: 97297,
  session_total: 234858,
};

const TARGET_REDUCTION_PCT = 75;

const corpus = openCorpus('backend/data/cmo.sqlite');
const handleMcp = createMcpHandler({ corpus });

async function call(method, params) {
  const res = await handleMcp(
    new Request('http://localhost/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  );
  const text = await res.text();
  return {
    bytes: Buffer.byteLength(text, 'utf8'),
    chars: text.length,
    text,
    json: JSON.parse(text),
  };
}

const pct = (before, after) => (((before - after) / before) * 100).toFixed(1);
const tok = (chars) => Math.round(chars / 4);

try {
  const tools1 = await call('tools/list', {});
  const tools2 = await call('tools/list', {});
  assert.equal(tools1.text, tools2.text, 'tools/list must be byte-identical across calls');

  const search = await call('tools/call', {
    name: 'search_cmos',
    arguments: { query: 'engineering curriculum', limit: 5 },
  });
  const searchPayload = JSON.parse(search.json.result.content[0].text);
  assert.equal(search.json.result.structuredContent, undefined);

  const cats = await call('tools/call', { name: 'list_categories', arguments: {} });
  assert.equal(cats.json.result.structuredContent, undefined);

  const years = await call('tools/call', { name: 'list_years', arguments: {} });
  assert.equal(years.json.result.structuredContent, undefined);

  let getSum = 0;
  let getFullMdSum = 0;
  let getFullTextSum = 0;
  for (const item of searchPayload.items) {
    const g = await call('tools/call', { name: 'get_cmo', arguments: { id: item.id } });
    assert.equal(g.json.result.structuredContent, undefined);
    const payload = JSON.parse(g.json.result.content[0].text);
    assert.equal(payload.text, undefined, 'default get_cmo must not duplicate plain_text');
    getSum += g.bytes;

    const gf = await call('tools/call', {
      name: 'get_cmo',
      arguments: { id: item.id, max_chars: 50000 },
    });
    getFullMdSum += gf.bytes;

    const gt = await call('tools/call', {
      name: 'get_cmo',
      arguments: { id: item.id, format: 'text', max_chars: 50000 },
    });
    getFullTextSum += gt.bytes;
  }

  const getAvg = Math.round(getSum / searchPayload.items.length);
  const getFullMdAvg = Math.round(getFullMdSum / searchPayload.items.length);
  const getFullTextAvg = Math.round(getFullTextSum / searchPayload.items.length);
  const sessionTotal =
    tools1.bytes + cats.bytes + 2 * search.bytes + 2 * getAvg;
  const sessionFullMdTotal =
    tools1.bytes + cats.bytes + 2 * search.bytes + 2 * getFullMdAvg;
  const sessionFullTextTotal =
    tools1.bytes + cats.bytes + 2 * search.bytes + 2 * getFullTextAvg;

  const rows = [
    ['tools/list', BASELINE.tools_list, tools1.bytes],
    ['search_cmos(5)', BASELINE.search_cmos, search.bytes],
    ['list_categories', BASELINE.list_categories, cats.bytes],
    ['list_years', BASELINE.list_years, years.bytes],
    ['get_cmo avg (default 4K slice)', BASELINE.get_cmo_avg_top5, getAvg],
    ['get_cmo avg (full md, 50K max)', BASELINE.get_cmo_avg_top5, getFullMdAvg],
    ['get_cmo avg (full text, 50K max)', BASELINE.get_cmo_avg_top5, getFullTextAvg],
    ['Session total (default)', BASELINE.session_total, sessionTotal],
    ['Session total (full md)', BASELINE.session_total, sessionFullMdTotal],
    ['Session total (full text)', BASELINE.session_total, sessionFullTextTotal],
  ];

  console.log('| Surface | Baseline (bytes / ~tok) | After (bytes / ~tok) | Reduction |');
  console.log('| --- | ---: | ---: | ---: |');
  for (const [label, before, after] of rows) {
    console.log(
      `| ${label} | ${before} (~${tok(before)}) | ${after} (~${tok(after)}) | ${pct(before, after)}% |`,
    );
  }

  assert.ok(
    tools1.bytes < BASELINE.tools_list,
    `tools/list grew: ${tools1.bytes} >= ${BASELINE.tools_list}`,
  );
  const sessionReduction = ((BASELINE.session_total - sessionTotal) / BASELINE.session_total) * 100;
  const fullMdReduction = ((BASELINE.session_total - sessionFullMdTotal) / BASELINE.session_total) * 100;
  const fullTextReduction = ((BASELINE.session_total - sessionFullTextTotal) / BASELINE.session_total) * 100;
  assert.ok(
    sessionReduction >= TARGET_REDUCTION_PCT,
    `Expected >=${TARGET_REDUCTION_PCT}% default session reduction, got ${sessionReduction.toFixed(1)}%`,
  );
  console.log(
    `\nPASS: default session -${sessionReduction.toFixed(1)}% (target >=${TARGET_REDUCTION_PCT}%), full-md -${fullMdReduction.toFixed(1)}%, full-text -${fullTextReduction.toFixed(1)}%, tools/list byte-identical & smaller.`,
  );
} finally {
  corpus.close();
}
