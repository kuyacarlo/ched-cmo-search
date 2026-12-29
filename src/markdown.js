// Minimal, escape-first Markdown -> HTML renderer for OCR/Markdown documents.
// Supports headings (downshifted to sit under the reader h2), paragraphs,
// blockquotes, ordered/unordered lists, fenced code, inline code, bold, italic,
// and http(s)/mailto/relative links. Raw HTML is always escaped.

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SAFE_LINK = /^(?:https?:\/\/|mailto:|\/(?!\/))/i;

function renderLink(raw) {
  const match = /^\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/.exec(raw);
  if (!match) return null;
  const label = match[1];
  const href = match[2];
  if (!SAFE_LINK.test(href)) return null;
  const external = /^(https?:|mailto:)/i.test(href);
  const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : '';
  return {
    html: `<a href="${escapeHtml(href)}"${attrs}>${renderInline(label)}</a>`,
    length: match[0].length,
  };
}

function findClosingDelimiter(text, delimiter, from) {
  let idx = text.indexOf(delimiter, from);
  while (idx !== -1) {
    if (delimiter.length === 1 && text[idx] === delimiter && text[idx + 1] === delimiter) {
      idx = text.indexOf(delimiter, idx + 2);
      continue;
    }
    return idx;
  }
  return -1;
}

function renderInline(raw, depth = 0) {
  if (depth > 6) return escapeHtml(raw);
  let out = '';
  let i = 0;
  const text = String(raw ?? '');
  while (i < text.length) {
    const ch = text[i];

    // Backslash escapes the next punctuation character.
    if (ch === '\\' && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!>]/.test(text[i + 1])) {
      out += escapeHtml(text[i + 1]);
      i += 2;
      continue;
    }

    if (ch === '`') {
      const end = text.indexOf('`', i + 1);
      if (end !== -1) {
        out += `<code>${escapeHtml(text.slice(i + 1, end))}</code>`;
        i = end + 1;
        continue;
      }
    }

    if (ch === '[') {
      const link = renderLink(text.slice(i));
      if (link) {
        out += link.html;
        i += link.length;
        continue;
      }
    }

    if (ch === '*' && text[i + 1] === '*') {
      const end = findClosingDelimiter(text, '**', i + 2);
      if (end > i + 2) {
        out += `<strong>${renderInline(text.slice(i + 2, end), depth + 1)}</strong>`;
        i = end + 2;
        continue;
      }
    }

    if (ch === '_' && text[i + 1] === '_') {
      const end = findClosingDelimiter(text, '__', i + 2);
      if (end > i + 2) {
        out += `<strong>${renderInline(text.slice(i + 2, end), depth + 1)}</strong>`;
        i = end + 2;
        continue;
      }
    }

    if (ch === '*') {
      const end = findClosingDelimiter(text, '*', i + 1);
      if (end > i + 1 && end !== i + 2) {
        out += `<em>${renderInline(text.slice(i + 1, end), depth + 1)}</em>`;
        i = end + 1;
        continue;
      }
    }

    if (ch === '_') {
      const prev = i === 0 ? '' : text[i - 1];
      const next = text[i + 1] || '';
      const boundedStart = !/[A-Za-z0-9]/.test(prev);
      if (boundedStart && next && !/\s/.test(next)) {
        const end = findClosingDelimiter(text, '_', i + 1);
        if (end > i + 1 && !/[A-Za-z0-9]/.test(text[end + 1] || '')) {
          out += `<em>${renderInline(text.slice(i + 1, end), depth + 1)}</em>`;
          i = end + 1;
          continue;
        }
      }
    }

    let next = i + 1;
    while (next < text.length && !/[\s`[\]*_\\]/.test(text[next])) next += 1;
    out += escapeHtml(text.slice(i, next));
    i = next;
  }
  return out;
}

const LIST_ITEM = /^(\s*)([-*+]|\d+[.)]|[A-Za-z]\)|[A-Za-z]\.\d+)\s+(.*)$/;

function listMarker(line) {
  const match = LIST_ITEM.exec(line);
  if (!match) return null;
  const indent = match[1].replace(/\t/g, '  ').length;
  const marker = match[2];
  if (/^[A-Za-z]\.\d+$/.test(marker)) {
    return {
      indent: indent + 2,
      ordered: false,
      listType: null,
      start: 1,
      text: `**${marker}** ${match[3]}`,
    };
  }
  if (/^[A-Za-z]\)$/.test(marker)) {
    const ch = marker[0];
    const isUpper = ch >= 'A' && ch <= 'Z';
    const base = isUpper ? 'A'.charCodeAt(0) : 'a'.charCodeAt(0);
    return {
      indent,
      ordered: true,
      listType: isUpper ? 'A' : 'a',
      start: ch.charCodeAt(0) - base + 1,
      text: match[3],
    };
  }
  return {
    indent,
    ordered: /\d/.test(marker),
    listType: /\d/.test(marker) ? '1' : null,
    start: /\d/.test(marker) ? Number.parseInt(marker, 10) : 1,
    text: match[3],
  };
}

function buildListTree(items) {
  const root = [];
  const stack = [{ indent: -1, children: root }];
  for (const item of items) {
    while (stack.length > 1 && item.indent <= stack[stack.length - 1].indent) stack.pop();
    const parent = stack[stack.length - 1];
    const node = {
      ordered: item.ordered,
      listType: item.listType || null,
      start: item.start,
      text: item.text,
      children: [],
    };
    parent.children.push(node);
    stack.push({ indent: item.indent, children: node.children });
  }
  return root;
}

function renderListNodes(nodes) {
  let html = '';
  let i = 0;
  while (i < nodes.length) {
    const ordered = nodes[i].ordered;
    const listType = nodes[i].listType || null;
    const tag = ordered ? 'ol' : 'ul';
    const typeAttr = ordered && listType && listType !== '1' ? ` type="${listType}"` : '';
    const startAttr = ordered && nodes[i].start !== 1 ? ` start="${nodes[i].start}"` : '';
    let body = '';
    while (
      i < nodes.length &&
      nodes[i].ordered === ordered &&
      (nodes[i].listType || null) === listType
    ) {
      const node = nodes[i];
      const nested = node.children.length ? renderListNodes(node.children) : '';
      body += `<li>${renderInline(node.text)}${nested}</li>`;
      i += 1;
    }
    html += `<${tag}${typeAttr}${startAttr}>${body}</${tag}>`;
  }
  return html;
}

function renderList(lines, startIndex) {
  const items = [];
  let i = startIndex;
  while (i < lines.length) {
    const line = lines[i];
    const marker = listMarker(line);
    if (marker) {
      items.push(marker);
      i += 1;
      continue;
    }
    if (line.trim() === '') {
      // Blank lines may separate loose list items; stop only if the next
      // non-blank line is not a list item.
      let j = i + 1;
      while (j < lines.length && lines[j].trim() === '') j += 1;
      if (j < lines.length && listMarker(lines[j])) {
        i = j;
        continue;
      }
      break;
    }
    if (/^\s+/.test(line) && items.length) {
      items[items.length - 1].text += ` ${line.trim()}`;
      i += 1;
      continue;
    }
    break;
  }
  return { html: renderListNodes(buildListTree(items)), next: i };
}

function isBlockStart(line) {
  if (/^\s{0,3}(#{1,6})\s+/.test(line)) return true;
  if (/^\s{0,3}(?:```|~~~)/.test(line)) return true;
  if (/^\s{0,3}>\s?/.test(line)) return true;
  if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) return true;
  if (listMarker(line)) return true;
  return false;
}

// Remove the converter-added leading H1 (document title) so the reader does
// not repeat the title already shown in the reader header.
export function stripLeadingHeading(source) {
  if (!source) return '';
  return String(source).replace(/^\s{0,3}#\s+[^\n]*(?:\n+|$)/, '');
}

export function stripLeadingHeaderBlock(source) {
  if (!source) return '';
  return String(source).replace(
    /^\s*(?:>\s*\*{0,2}Republic of the Philippines\*{0,2}[^\n]*(?:\n>[^\n]*)*\n*)/i,
    '',
  );
}

export function renderMarkdown(source) {
  if (!source) return '';
  const lines = String(source).replace(/\r\n?/g, '\n').split('\n');
  const headingStack = [];
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === '') {
      i += 1;
      continue;
    }

    const fence = /^\s{0,3}(```|~~~)\s*([\w-]*)\s*$/.exec(line);
    if (fence) {
      const marker = fence[1];
      const code = [];
      i += 1;
      while (i < lines.length && !new RegExp(`^\\s{0,3}${marker}\\s*$`).test(lines[i])) {
        code.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }

    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      const rawLevel = heading[1].length;
      while (headingStack.length && headingStack[headingStack.length - 1] >= rawLevel) {
        headingStack.pop();
      }
      const level = Math.min(6, 3 + headingStack.length);
      headingStack.push(rawLevel);
      out.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      out.push('<hr>');
      i += 1;
      continue;
    }

    if (/^\s{0,3}>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s{0,3}>\s?/, ''));
        i += 1;
      }
      const inner = quoteLines
        .map((ql) => renderInline(ql))
        .filter((rendered) => rendered !== '')
        .join('<br>');
      const isLetterhead =
        out.length === 0 &&
        /Republic of the Philippines|Office of the President|Commission on Higher Education/i.test(
          quoteLines.join('\n'),
        );
      out.push(`<blockquote${isLetterhead ? ' class="letterhead"' : ''}><p>${inner}</p></blockquote>`);
      continue;
    }

    if (listMarker(line)) {
      const list = renderList(lines, i);
      out.push(list.html);
      i = list.next;
      continue;
    }

    const paragraph = [line];
    i += 1;
    while (i < lines.length && lines[i].trim() !== '' && !isBlockStart(lines[i])) {
      paragraph.push(lines[i]);
      i += 1;
    }
    out.push(`<p>${renderInline(paragraph.map((p) => p.trim()).join(' '))}</p>`);
  }

  return out.join('\n');
}

// Render plain text (fulltext fallback) as safe paragraphs.
export function renderPlainText(text) {
  if (!text) return '';
  const blocks = String(text)
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  return blocks
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('\n');
}

// Wrap query tokens in <mark> over escaped text, never re-parsing HTML.
export function highlightTerms(text, query) {
  const source = String(text ?? '');
  const tokens = [
    ...new Set(
      String(query ?? '')
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu) || [],
    ),
  ]
    .filter((token) => token.length >= 2)
    .sort((a, b) => b.length - a.length);
  if (tokens.length === 0) return escapeHtml(source);
  const pattern = tokens.map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const regex = new RegExp(`(${pattern})`, 'gi');
  let out = '';
  let last = 0;
  for (const match of source.matchAll(regex)) {
    const index = match.index ?? 0;
    out += escapeHtml(source.slice(last, index));
    out += `<mark>${escapeHtml(match[0])}</mark>`;
    last = index + match[0].length;
  }
  out += escapeHtml(source.slice(last));
  return out;
}
