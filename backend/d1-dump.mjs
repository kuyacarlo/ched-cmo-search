#!/usr/bin/env node
// Convert the locally built backend/data/cmo.sqlite into a plain SQL file that
// can be imported into Cloudflare D1:
//
//   node backend/d1-dump.mjs [--db <sqlite>] [--out <sql>]
//   pnpm wrangler d1 execute ched-cmo-search --remote --file backend/data/d1-import.sql
//
// D1 rejects SQL statements over 100,000 bytes, so large Markdown / plain-text
// bodies are loaded in chunks via `markdown = markdown || '...'` updates. Every
// emitted statement is kept comfortably under that limit (see MAX_CHUNK_BYTES).
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const D1_MAX_STATEMENT_BYTES = 100_000;
// Raw escaped SQL string budget per UPDATE chunk; statement overhead is tiny,
// leaving headroom under D1's 100 KB statement limit.
export const MAX_CHUNK_BYTES = 60_000;

function sqlString(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function codePointUtf8Length(codePoint) {
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  if (codePoint <= 0xffff) return 3;
  return 4;
}

export function* sqlTextChunks(text, maxBytes = MAX_CHUNK_BYTES) {
  const src = String(text);
  let index = 0;
  while (index < src.length) {
    let end = index;
    let bytes = 0;
    while (end < src.length) {
      const codePoint = src.codePointAt(end);
      const units = codePoint > 0xffff ? 2 : 1;
      const escaped = codePoint === 0x27 ? 2 : 1; // ' -> ''
      const size = codePointUtf8Length(codePoint) * escaped;
      if (bytes > 0 && bytes + size > maxBytes) break;
      bytes += size;
      end += units;
    }
    yield src.slice(index, end);
    index = end;
  }
}

const SCHEMA_STATEMENTS = [
  'DROP TABLE IF EXISTS documents_fts',
  'DROP TABLE IF EXISTS documents',
  'DROP TABLE IF EXISTS meta',
  `CREATE TABLE documents (
    rowid INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    year INTEGER NOT NULL,
    cmo_no TEXT NOT NULL,
    cmo_reference TEXT NOT NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    source_url TEXT NOT NULL,
    md_path TEXT NOT NULL,
    markdown TEXT NOT NULL,
    plain_text TEXT NOT NULL
  )`,
  'CREATE INDEX documents_year_idx ON documents(year)',
  'CREATE INDEX documents_category_idx ON documents(category)',
  `CREATE VIRTUAL TABLE documents_fts USING fts5(
    cmo_reference,
    title,
    plain_text,
    content='documents',
    content_rowid='rowid',
    tokenize='unicode61 remove_diacritics 2'
  )`,
  `CREATE TABLE meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
];

export function buildD1Statements(db) {
  const statements = [...SCHEMA_STATEMENTS];

  const metaRows = db.prepare('SELECT key, value FROM meta ORDER BY key').all();
  for (const row of metaRows) {
    statements.push(
      `INSERT INTO meta (key, value) VALUES (${sqlString(row.key)}, ${sqlString(row.value)})`,
    );
  }

  const docs = db
    .prepare(
      `SELECT rowid, id, year, cmo_no, cmo_reference, title, category, source_url, md_path, markdown, plain_text
       FROM documents ORDER BY rowid`,
    )
    .all();

  for (const row of docs) {
    for (const [name, value] of [
      ['markdown', row.markdown],
      ['plain_text', row.plain_text],
    ]) {
      if (String(value).includes('\u0000')) {
        throw new Error(
          `Document ${row.id} ${name} contains a NUL character, which cannot be emitted into a D1 SQL import file.`,
        );
      }
    }

    statements.push(
      `INSERT INTO documents (rowid, id, year, cmo_no, cmo_reference, title, category, source_url, md_path, markdown, plain_text) VALUES (${Number(
        row.rowid,
      )}, ${sqlString(row.id)}, ${Number(row.year)}, ${sqlString(row.cmo_no)}, ${sqlString(
        row.cmo_reference,
      )}, ${sqlString(row.title)}, ${sqlString(row.category)}, ${sqlString(
        row.source_url,
      )}, ${sqlString(row.md_path)}, '', '')`,
    );

    for (const [column, value] of [
      ['markdown', row.markdown],
      ['plain_text', row.plain_text],
    ]) {
      const text = String(value);
      if (!text) continue;
      for (const chunk of sqlTextChunks(text)) {
        statements.push(
          `UPDATE documents SET ${column} = ${column} || ${sqlString(chunk)} WHERE rowid = ${Number(
            row.rowid,
          )}`,
        );
      }
    }
  }

  statements.push("INSERT INTO documents_fts(documents_fts) VALUES('rebuild')");

  return { statements, count: docs.length };
}

export function buildD1Sql(dbPath) {
  const resolved = resolve(dbPath);
  if (!existsSync(resolved)) {
    throw new Error(`CMO SQLite index not found at ${resolved}. Run \`pnpm api:index\` first.`);
  }
  const db = new DatabaseSync(resolved, { readOnly: true });
  try {
    const { statements, count } = buildD1Statements(db);
    let maxStatementBytes = 0;
    for (const statement of statements) {
      const bytes = Buffer.byteLength(statement, 'utf8') + 1; // include ';'
      if (bytes > maxStatementBytes) maxStatementBytes = bytes;
      if (bytes > D1_MAX_STATEMENT_BYTES) {
        throw new Error(
          `Generated statement is ${bytes} bytes, over the D1 limit of ${D1_MAX_STATEMENT_BYTES}.`,
        );
      }
    }
    const sql = `${statements.join(';\n')};\n`;
    return {
      sql,
      statements: statements.length,
      count,
      bytes: Buffer.byteLength(sql, 'utf8'),
      maxStatementBytes,
    };
  } finally {
    db.close();
  }
}

export function writeD1Sql({ dbPath, outPath, log = () => {} } = {}) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const source = resolve(dbPath || join(root, 'backend', 'data', 'cmo.sqlite'));
  const target = resolve(outPath || join(root, 'backend', 'data', 'd1-import.sql'));
  const result = buildD1Sql(source);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, result.sql);
  const stats = { ...result, outPath: target };
  delete stats.sql;
  log(
    `d1-import.sql: ${stats.count} records, ${stats.statements} statements, ${(
      stats.bytes / 1e6
    ).toFixed(1)} MB, max statement ${(stats.maxStatementBytes / 1000).toFixed(1)} KB → ${target}`,
  );
  return stats;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--db') args.dbPath = argv[++i];
    else if (arg === '--out') args.outPath = argv[++i];
    else if (arg === '--quiet') args.quiet = true;
    else if (arg === '--help' || arg === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      console.log('Usage: node backend/d1-dump.mjs [--db <cmo.sqlite>] [--out <d1-import.sql>] [--quiet]');
      process.exit(0);
    }
    const stats = writeD1Sql({
      dbPath: args.dbPath,
      outPath: args.outPath,
      log: args.quiet ? () => {} : (line) => console.log(line),
    });
    if (args.quiet) {
      console.log(`d1-import.sql written: ${stats.outPath}`);
    }
  } catch (err) {
    console.error(`d1-dump failed: ${err.message}`);
    process.exit(1);
  }
}
