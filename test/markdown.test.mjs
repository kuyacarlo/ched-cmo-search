import assert from 'node:assert/strict';
import {
  escapeHtml,
  highlightTerms,
  renderMarkdown,
  renderPlainText,
  stripLeadingHeading,
} from '../src/markdown.js';

assert.equal(escapeHtml(`<a href="x" onclick='y'>&`), '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;');

// Headings downshift under the reader's h2 without skipping levels.
assert.match(renderMarkdown('# Title'), /^<h3>Title<\/h3>$/);
assert.match(renderMarkdown('## Sub'), /^<h3>Sub<\/h3>$/);
assert.match(renderMarkdown('### Section I'), /^<h3>Section I<\/h3>$/);
assert.match(renderMarkdown('# Title\n\n## Sub\n\n### Deep'), /<h3>Title<\/h3>\n<h4>Sub<\/h4>\n<h5>Deep<\/h5>/);
assert.match(renderMarkdown('# Title\n\n### Skipped'), /<h3>Title<\/h3>\n<h4>Skipped<\/h4>/);

// Paragraphs, bold, italic, inline code.
assert.equal(renderMarkdown('Hello **world** and *friends*.'), '<p>Hello <strong>world</strong> and <em>friends</em>.</p>');
assert.equal(renderMarkdown('Run `npm test` now'), '<p>Run <code>npm test</code> now</p>');
assert.equal(renderMarkdown('snake_case_word stays'), '<p>snake_case_word stays</p>');
assert.equal(renderMarkdown('line one\nline two'), '<p>line one line two</p>');

// Blockquote, including empty quote lines. Leading CHED letterhead is plain
// letterhead, not a callout; later blockquotes keep the default blockquote.
assert.equal(
  renderMarkdown('> **Republic of the Philippines**\n>\n> **CMO No. 1**'),
  '<blockquote class="letterhead"><p><strong>Republic of the Philippines</strong><br><strong>CMO No. 1</strong></p></blockquote>',
);
assert.equal(
  renderMarkdown('> note to reader'),
  '<blockquote><p>note to reader</p></blockquote>',
);
assert.equal(
  renderMarkdown('> note\n\n> another'),
  '<blockquote><p>note</p></blockquote>\n<blockquote><p>another</p></blockquote>',
);

// Leading converter-added title is stripped so the reader does not repeat it.
assert.equal(stripLeadingHeading('\n# CMO No. 02 — Title\n\n> Body\n'), '> Body\n');
assert.equal(stripLeadingHeading('## Subheading\n\nBody'), '## Subheading\n\nBody');
assert.equal(stripLeadingHeading('Body only'), 'Body only');

// Lists: ordered with start, unordered, loose items, nesting.
assert.equal(
  renderMarkdown('1. First\n2. Second'),
  '<ol><li>First</li><li>Second</li></ol>',
);
assert.equal(renderMarkdown('3. Third\n4. Fourth'), '<ol start="3"><li>Third</li><li>Fourth</li></ol>');
assert.equal(renderMarkdown('- A\n- B'), '<ul><li>A</li><li>B</li></ul>');
assert.equal(renderMarkdown('1. One\n\n2. Two'), '<ol><li>One</li><li>Two</li></ol>');
assert.equal(
  renderMarkdown('- Parent\n  - Child\n- Sibling'),
  '<ul><li>Parent<ul><li>Child</li></ul></li><li>Sibling</li></ul>',
);

// Code fences and horizontal rules.
assert.equal(renderMarkdown('```\n<script>x</script>\n```'), '<pre><code>&lt;script&gt;x&lt;/script&gt;</code></pre>');
assert.equal(renderMarkdown('---'), '<hr>');

// Links: safe schemes allowed, unsafe stripped to text.
assert.equal(
  renderMarkdown('[CHED](https://ched.gov.ph)'),
  '<p><a href="https://ched.gov.ph" target="_blank" rel="noopener noreferrer">CHED</a></p>',
);
assert.equal(renderMarkdown('[mail](mailto:a@b.test)'), '<p><a href="mailto:a@b.test" target="_blank" rel="noopener noreferrer">mail</a></p>');
assert.equal(renderMarkdown('[local](/full-text)'), '<p><a href="/full-text">local</a></p>');
assert.equal(renderMarkdown('[x](javascript:alert(1))'), '<p>[x](javascript:alert(1))</p>');
assert.equal(renderMarkdown('[x](//evil.example/path)'), '<p>[x](//evil.example/path)</p>');

// XSS: raw HTML is escaped everywhere.
const xss = renderMarkdown(
  '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n# <script>hi</script>\n\n[click](javascript:alert(1))\n\n**<b>bold</b>**',
);
assert.ok(!xss.includes('<script'), `script tag leaked: ${xss}`);
assert.ok(!xss.includes('<img'), `img tag leaked: ${xss}`);
assert.ok(!xss.includes('<b>'), `b tag leaked: ${xss}`);
assert.ok(!/href="javascript:/i.test(xss), `javascript href leaked: ${xss}`);
assert.ok(xss.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

const attrInjection = renderMarkdown('[x](https://a.test/"onmouseover="alert(1))');
assert.ok(!attrInjection.includes('" onmouseover="') && !attrInjection.includes('onmouseover="alert'));
assert.ok(attrInjection.includes('&quot;onmouseover=&quot;'));

// highlightTerms escapes while marking matches.
assert.equal(highlightTerms('Teacher education rocks', 'teacher education'), '<mark>Teacher</mark> <mark>education</mark> rocks');
assert.equal(highlightTerms('a < bb & c', 'bb'), 'a &lt; <mark>bb</mark> &amp; c');
assert.equal(highlightTerms('<script>alert(1)</script>', 'script'), '&lt;<mark>script</mark>&gt;alert(1)&lt;/<mark>script</mark>&gt;');
assert.equal(highlightTerms('no match & <tag>', 'zzz'), 'no match &amp; &lt;tag&gt;');
assert.equal(highlightTerms('plain', ''), 'plain');

// renderPlainText escapes and preserves line breaks.
assert.equal(renderPlainText('a\nb\n\n<script>'), '<p>a<br>b</p>\n<p>&lt;script&gt;</p>');

console.log('markdown.test.mjs: all assertions passed');
