// Policy category metadata (mockup order and labels) and shared formatting.

export const CATEGORY_META = Object.freeze([
  {
    slug: 'administrative_governance',
    label: 'Administrative governance',
    description:
      'Institutional recognition, autonomous and deregulated status grants, SUC board governance, tuition and other school fee guidelines, and regional office compliance rules.',
  },
  {
    slug: 'curriculum_program',
    label: 'Curriculum program',
    description:
      'Policies, Standards, and Guidelines (PSGs) for specific undergraduate and graduate degree programs including Teacher Education, Engineering, Information Technology, Nursing, and Maritime.',
  },
  {
    slug: 'curriculum_college',
    label: 'Curriculum college',
    description:
      'General Education Curriculum (GEC) frameworks, NSTP implementation, Rizal and Philippine History mandates, ODeL delivery standards, and cross-disciplinary college requirements.',
  },
  {
    slug: 'scholarship_student_services',
    label: 'Scholarship and student services',
    description:
      'Implementing rules for CHED Merit Scholarship Program (CMSP), Tulong Dunong, UniFAST tertiary education subsidies, student internships, and campus wellness directives.',
  },
  {
    slug: 'faculty_development',
    label: 'Faculty development',
    description:
      'Scholarships for Staff and Instructors’ Knowledge Advancement Program (SIKAP), K-12 transition faculty grants, and doctoral qualification standards.',
  },
  {
    slug: 'research_journals',
    label: 'Research journals',
    description:
      'CHED Journal Accreditation Service (JAS) standards, refereed publication indexing criteria, and ethical research publication guidelines.',
  },
]);

const BY_SLUG = new Map(CATEGORY_META.map((entry) => [entry.slug, entry]));

export function categoryLabel(slug) {
  if (!slug) return 'Uncategorized';
  return BY_SLUG.get(slug)?.label || String(slug).replace(/_/g, ' ');
}

export function categoryDescription(slug) {
  return BY_SLUG.get(slug)?.description || '';
}

// Known categories first in mockup order, then any unexpected slugs sorted.
export function orderCategories(slugs = []) {
  const present = new Set(slugs);
  const ordered = CATEGORY_META.filter((entry) => present.has(entry.slug)).map((entry) => entry.slug);
  const extras = [...present].filter((slug) => !BY_SLUG.has(slug)).sort();
  return [...ordered, ...extras];
}

export function formatNumber(value) {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('en-US');
}

export function formatChars(value) {
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return `${n.toLocaleString('en-US')} chars`;
}

export function formatYearRange(years) {
  if (!years || !Number.isFinite(years.min) || !Number.isFinite(years.max)) return '';
  return `${years.min}–${years.max}`;
}

export function formatUpdated(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function seriesYears(years) {
  if (!years || !Number.isFinite(years.min) || !Number.isFinite(years.max)) return [];
  const out = [];
  for (let y = years.max; y >= years.min; y -= 1) out.push(y);
  return out;
}
