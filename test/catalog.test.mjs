import assert from 'node:assert/strict';
import {
  CATEGORY_META,
  categoryDescription,
  categoryLabel,
  formatChars,
  formatNumber,
  formatUpdated,
  formatYearRange,
  orderCategories,
  seriesYears,
} from '../src/catalog.js';

assert.equal(categoryLabel('administrative_governance'), 'Administrative governance');
assert.equal(categoryLabel('scholarship_student_services'), 'Scholarship and student services');
assert.equal(categoryLabel('unknown_slug'), 'unknown slug');
assert.equal(categoryLabel(null), 'Uncategorized');
assert.ok(categoryDescription('curriculum_program').includes('Teacher Education'));

assert.deepEqual(
  orderCategories(['research_journals', 'curriculum_program', 'administrative_governance']),
  ['administrative_governance', 'curriculum_program', 'research_journals'],
);
assert.deepEqual(orderCategories(['zeta', 'alpha']), ['alpha', 'zeta']);
assert.equal(orderCategories().length, 0);
assert.equal(CATEGORY_META.length, 6);

assert.equal(formatNumber(969), '969');
assert.equal(formatNumber(2026), '2,026');
assert.equal(formatNumber(NaN), '—');
assert.equal(formatChars(28410), '28,410 chars');
assert.equal(formatChars(null), '');
assert.equal(formatYearRange({ min: 2000, max: 2026 }), '2000–2026');
assert.equal(formatYearRange(null), '');
assert.equal(formatUpdated('2026-12-25T02:01:50.937Z'), 'Dec 25, 2026');
assert.equal(formatUpdated('not a date'), '');
assert.deepEqual(seriesYears({ min: 2024, max: 2026 }), [2026, 2025, 2024]);
assert.deepEqual(seriesYears(null), []);

console.log('catalog.test.mjs: all assertions passed');
