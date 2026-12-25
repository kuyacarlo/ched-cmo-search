#!/usr/bin/env node
// Builds backend/data/cmo.sqlite from data/cmo_index.jsonl and the full-text
// Markdown corpus under downloads/<year>/*.md.
//
// Run via `pnpm api:index` (or `node backend/build-index.mjs`). The SQLite file
// is generated and gitignored; it is the read model for the public API:
//   documents        metadata + Markdown body + plain text per CMO
//   documents_fts    FTS5 (BM25) external-content index over those documents
//   meta             build metadata (counts, year span, categories)
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cmoIdFor } from './src/ids.mjs';
import { markdownToPlainText, parseFrontmatter } from './src/markdown.mjs';

export const SCHEMA_VERSION = 1;
const REQUIRED_FIELDS = ['year', 'cmo_no', 'cmo_reference', 'title', 'category', 'url'];

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function deriveMarkdownPath(record) {
  let pathname;
  try {
    pathname = new URL(record.url).pathname;
  } catch {
    return null;
  }
  const file = decodeURIComponent(pathname.slice(pathname.lastIndexOf('/') + 1));
  const stem = file.slice(0, file.length - extname(file).length);
  return `downloads/${record.year}/${stem}.md`;
}

function readIndexRecords(indexPath) {
  if (!existsSync(indexPath)) {
    throw new Error(`Missing metadata index: ${indexPath}`);
  }
  const records = [];
  const problems = [];
  let lineNo = 0;
  for (const line of readFileSync(indexPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    lineNo++;
    let record;
    try {
      record = JSON.parse(trimmed);
    } catch (err) {
      problems.push(`line ${lineNo}: invalid JSON (${err.message})`);
      continue;
    }
    const missing = REQUIRED_FIELDS.filter(
      (key) => record[key] === undefined || record[key] === null || record[key] === '',
    );
    if (missing.length) {
      problems.push(`line ${lineNo}: missing ${missing.join(', ')}`);
      continue;
    }
    if (typeof record.year !== 'number' || record.year < 1900 || record.year > 2100) {
      problems.push(`line ${lineNo}: implausible year ${JSON.stringify(record.year)}`);
      continue;
    }
    if (typeof record.url !== 'string' || !/^https?:\/\//.test(record.url)) {
      problems.push(`line ${lineNo}: bad url ${JSON.stringify(record.url)}`);
      continue;
    }
    records.push(record);
  }
  return { records, problems };
}

function readMarkdownCorpus(downloadsDir) {
  const byUrl = new Map();
  const byPath = new Map();
  const problems = [];
  if (!existsSync(downloadsDir)) {
    throw new Error(`Missing downloads directory: ${downloadsDir}`);
  }
  let bytes = 0;
  let fileCount = 0;

  for (const entry of readdirSync(downloadsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const yearDir = join(downloadsDir, entry.name);
    for (const file of readdirSync(yearDir)) {
      if (!file.endsWith('.md')) continue;
      const fullPath = join(yearDir, file);
      const relPath = relative(resolve(downloadsDir, '..'), fullPath).split(sep).join('/');
      let raw;
      try {
        raw = readFileSync(fullPath, 'utf8');
      } catch (err) {
        problems.push(`${relPath}: unreadable (${err.message})`);
        continue;
      }
      const { data, body } = parseFrontmatter(raw);
      const entryValue = {
        relPath,
        body,
        plainText: markdownToPlainText(body),
        frontmatter: data,
      };
      bytes += Buffer.byteLength(raw);
      fileCount++;
      byPath.set(relPath, entryValue);
      if (typeof data.source_url === 'string' && data.source_url) {
        byUrl.set(data.source_url, entryValue);
      }
      if (typeof data.source_pdf === 'string' && data.source_pdf) {
        // source_pdf is a repo-relative path, not a URL; keep path map only.
      }
    }
  }
  return { byUrl, byPath, problems, bytes, fileCount };
}

export function buildIndex({ rootDir = DEFAULT_ROOT, outPath, log = () => {} } = {}) {
  const root = resolve(rootDir);
  const output = resolve(outPath || join(root, 'backend', 'data', 'cmo.sqlite'));
  const indexPath = join(root, 'data', 'cmo_index.jsonl');
  const downloadsDir = join(root, 'downloads');

  const { records, problems: indexProblems } = readIndexRecords(indexPath);
  const corpus = readMarkdownCorpus(downloadsDir);
  const problems = [...indexProblems, ...corpus.problems];

  mkdirSync(dirname(output), { recursive: true });
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    rmSync(output + suffix, { force: true });
  }

  const db = new DatabaseSync(output);
  let count = 0;
  let skipped = 0;
  let markdownChars = 0;

  try {
    db.exec(`
      PRAGMA journal_mode = OFF;
      PRAGMA synchronous = OFF;
      CREATE TABLE documents (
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
      );
      CREATE INDEX documents_year_idx ON documents(year);
      CREATE INDEX documents_category_idx ON documents(category);
      CREATE VIRTUAL TABLE documents_fts USING fts5(
        cmo_reference,
        title,
        plain_text,
        content='documents',
        content_rowid='rowid',
        tokenize='unicode61 remove_diacritics 2'
      );
      CREATE TABLE meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    const insert = db.prepare(`
      INSERT INTO documents (
        id, year, cmo_no, cmo_reference, title, category, source_url, md_path, markdown, plain_text
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN');
    try {
      for (const record of records) {
        const derived = deriveMarkdownPath(record);
        const mdEntry = corpus.byUrl.get(record.url) || (derived ? corpus.byPath.get(derived) : undefined);
        if (!mdEntry) {
          problems.push(`CMO ${record.cmo_reference} (${record.year}): missing markdown (${derived || 'no path'})`);
          skipped++;
          continue;
        }
        if (!mdEntry.plainText) {
          problems.push(`CMO ${record.cmo_reference} (${record.year}): empty body in ${mdEntry.relPath}`);
          skipped++;
          continue;
        }
        insert.run(
          cmoIdFor(record.url),
          record.year,
          String(record.cmo_no),
          String(record.cmo_reference),
          String(record.title),
          String(record.category),
          record.url,
          mdEntry.relPath,
          mdEntry.body,
          mdEntry.plainText,
        );
        count++;
        markdownChars += mdEntry.body.length;
      }
      if (count === 0) {
        throw new Error('cmo_index.jsonl produced 0 indexed records — aborting.');
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    db.exec("INSERT INTO documents_fts(documents_fts) VALUES('rebuild');");

    const years = db.prepare('SELECT MIN(year) AS min, MAX(year) AS max FROM documents').get();
    const categories = db
      .prepare('SELECT DISTINCT category FROM documents ORDER BY category')
      .all()
      .map((row) => row.category);

    const metaRows = {
      schema_version: String(SCHEMA_VERSION),
      built_at: new Date().toISOString(),
      document_count: String(count),
      skipped_count: String(skipped),
      year_min: String(years.min),
      year_max: String(years.max),
      categories: JSON.stringify(categories),
      source: 'data/cmo_index.jsonl + downloads/*/*.md',
    };
    const setMeta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
    for (const [key, value] of Object.entries(metaRows)) setMeta.run(key, value);

    const stats = {
      outPath: output,
      count,
      skipped,
      years: { min: years.min, max: years.max },
      categories,
      markdownChars,
      markdownFiles: corpus.fileCount,
      markdownBytes: corpus.bytes,
      dbBytes: statSync(output).size,
    };

    for (const problem of problems.slice(0, 20)) log(`  ! ${problem}`);
    if (problems.length > 20) log(`  ! …and ${problems.length - 20} more`);
    if (problems.length) log(`${problems.length} problem(s) reported during index build.`);

    return stats;
  } finally {
    db.close();
  }
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root') args.rootDir = argv[++i];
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
      console.log('Usage: node backend/build-index.mjs [--root <repo>] [--out <sqlite>] [--quiet]');
      process.exit(0);
    }
    const log = args.quiet ? () => {} : (line) => console.error(line);
    const stats = buildIndex({ rootDir: args.rootDir, outPath: args.outPath, log });
    console.log(
      `cmo.sqlite: ${stats.count} records, ${stats.markdownFiles} markdown files (${(
        stats.markdownBytes / 1e6
      ).toFixed(1)} MB), years ${stats.years.min}–${stats.years.max}, skipped ${stats.skipped} → ${stats.outPath} (${
        (stats.dbBytes / 1e6).toFixed(1)
      } MB)`,
    );
  } catch (err) {
    console.error(`build-index failed: ${err.message}`);
    process.exit(1);
  }
}
