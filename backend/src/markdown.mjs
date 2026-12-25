// Minimal, dependency-free helpers for the corpus Markdown files. These only
// need to handle the shape produced by scripts/ocr-to-markdown.py, not every
// Markdown construct in existence.

export function parseFrontmatter(text) {
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  if (!src.startsWith('---')) return { data: {}, body: src };

  const match = src.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return { data: {}, body: src };

  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim();
    if (!key) continue;
    let value = line.slice(colon + 1).trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      try {
        value = JSON.parse(value);
      } catch {
        value = value.slice(1, -1);
      }
    } else if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1).replaceAll("''", "'");
    }
    data[key] = value;
  }

  return { data, body: src.slice(match[0].length) };
}

export function markdownToPlainText(markdown) {
  let text = String(markdown ?? '').replace(/\r\n/g, '\n');

  text = text.replace(/^```[^\n]*\n?/gm, '');
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  text = text.replace(/<\/?[A-Za-z][^>]*>/g, ' ');
  text = text.replace(/&nbsp;/gi, ' ');
  text = text.replace(/^\s{0,3}#{1,6}\s*/gm, '');
  text = text.replace(/^\s{0,3}>\s?/gm, '');
  text = text.replace(/^\s{0,3}(?:[-*+]|\d+[.)])\s+/gm, '');
  text = text.replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, (line) => (line.includes('|') ? '' : line));
  text = text.replace(/\|/g, ' ');
  text = text.replace(/(\*\*|__)(.*?)\1/g, '$2');
  text = text.replace(/\*([^*\n]+)\*/g, '$1');
  text = text.replace(/`([^`]*)`/g, '$1');
  text = text.replace(/[ \t]+/g, ' ');
  text = text.replace(/ *\n */g, '\n');
  text = text.replace(/\n{3,}/g, '\n\n').trim();

  return text;
}
