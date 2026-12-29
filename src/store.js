// Shared cache/state for the app. One small module owns discovery, per-category
// and per-year counts, representative lists, document bodies, and the MCP probe.
import { memoNumber, memoSlugKey, orderCategories } from './catalog.js';

export function mapLimit(items, limit, fn) {
  if (items.length === 0) return Promise.resolve([]);
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index], index);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  return Promise.all(workers).then(() => results);
}

function memo(map, key, loader, onResolved) {
  if (map.has(key)) return map.get(key);
  const promise = loader()
    .then((value) => {
      if (onResolved) onResolved(key, value);
      return value;
    })
    .catch((err) => {
      map.delete(key);
      throw err;
    });
  map.set(key, promise);
  return promise;
}

export function createStore(api) {
  let discoveryValue = null;
  let discoveryPromise = null;
  let catalogValue = null;
  let catalogPromise = null;

  const categoryCounts = new Map();
  const categoryCountValues = new Map();
  const categoryDocs = new Map();
  const categoryDocValues = new Map();
  const yearCounts = new Map();
  const yearCountValues = new Map();
  const yearDocs = new Map();
  const yearlyDocValues = new Map();
  const documents = new Map();
  let mcpValue = null;
  let mcpPromise = null;

  function getCatalog() {
    if (catalogValue) return Promise.resolve(catalogValue);
    if (!catalogPromise) {
      catalogPromise = api
        .loadCatalog()
        .then((records) => {
          catalogValue = records;
          for (const doc of records) {
            if (doc.category) {
              categoryCountValues.set(doc.category, (categoryCountValues.get(doc.category) || 0) + 1);
            }
            if (doc.year !== null && doc.year !== undefined) {
              yearCountValues.set(doc.year, (yearCountValues.get(doc.year) || 0) + 1);
            }
          }
          return records;
        })
        .catch((err) => {
          catalogPromise = null;
          throw err;
        });
    }
    return catalogPromise;
  }

  function compareNewest(a, b) {
    if (b.year !== a.year) return (b.year || 0) - (a.year || 0);
    return String(a.id).localeCompare(String(b.id));
  }

  function filterCatalog(records, { year, category } = {}) {
    const y = year === undefined || year === null || year === '' ? null : Number(year);
    const cat = category || null;
    return records.filter(
      (doc) => (y === null || doc.year === y) && (cat === null || doc.category === cat),
    );
  }

  function discoveryFromCatalog(records) {
    const recordsYears = records
      .map((doc) => doc.year)
      .filter((year) => Number.isFinite(year));
    const categories = orderCategories([...new Set(records.map((doc) => doc.category).filter(Boolean))]);
    return {
      name: 'CHED CMO Search Public API',
      datasetName: 'CHED Memorandum Orders',
      description: '',
      records: records.length,
      years: {
        min: recordsYears.length ? Math.min(...recordsYears) : null,
        max: recordsYears.length ? Math.max(...recordsYears) : null,
      },
      categories,
      limits: { searchResults: 10, queryCharacters: 500, listResults: 100 },
      endpoints: {},
      datasets: ['cmo'],
      notice: '',
      updatedAt: null,
    };
  }

  function getDiscovery() {
    if (!catalogPromise) void getCatalog().catch(() => {});
    if (discoveryValue) return Promise.resolve(discoveryValue);
    if (!discoveryPromise) {
      discoveryPromise = api
        .discovery()
        .then((value) => {
          discoveryValue = value;
          return value;
        })
        .catch(async (err) => {
          try {
            const value = discoveryFromCatalog(await getCatalog());
            discoveryValue = value;
            return value;
          } catch {
            discoveryPromise = null;
            throw err;
          }
        });
    }
    return discoveryPromise;
  }

  function listDocuments({ year = null, category = null, limit = 50, offset = 0 } = {}) {
    const lim = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Number(limit) : 50;
    const off = Number.isFinite(Number(offset)) && Number(offset) > 0 ? Number(offset) : 0;
    return getCatalog().then((records) => {
      const filtered = filterCatalog(records, { year, category }).sort(compareNewest);
      const items = filtered.slice(off, off + lim);
      return {
        items,
        meta: {
          year: year === null || year === '' ? null : Number(year),
          category: category || null,
          limit: lim,
          offset: off,
          count: items.length,
          total: filtered.length,
        },
        notice: '',
      };
    });
  }

  function peekCategoryCount(slug) {
    return categoryCountValues.has(slug) ? categoryCountValues.get(slug) : null;
  }

  function loadCategoryCount(slug) {
    if (categoryCountValues.has(slug)) return Promise.resolve(categoryCountValues.get(slug));
    return getCatalog().then(() => categoryCountValues.get(slug) ?? 0);
  }

  function peekCategoryDocs(slug) {
    return categoryDocValues.has(slug) ? categoryDocValues.get(slug) : null;
  }

  function loadCategoryDocs(slug, limit = 3) {
    if (categoryDocValues.has(slug)) return Promise.resolve(categoryDocValues.get(slug));
    return getCatalog().then((records) => {
      const items = filterCatalog(records, { category: slug }).sort(compareNewest).slice(0, limit);
      categoryDocValues.set(slug, items);
      return items;
    });
  }

  function peekYearCount(year) {
    return yearCountValues.has(year) ? yearCountValues.get(year) : null;
  }

  function loadYearCount(year) {
    if (yearCountValues.has(year)) return Promise.resolve(yearCountValues.get(year));
    return getCatalog().then(() => yearCountValues.get(year) ?? 0);
  }

  function loadYearDocs(year, limit = 4) {
    const key = `${year}:${limit}`;
    if (yearlyDocValues.has(key)) return Promise.resolve(yearlyDocValues.get(key));
    return getCatalog().then((records) => {
      const items = filterCatalog(records, { year }).sort(compareNewest).slice(0, limit);
      yearlyDocValues.set(key, items);
      return items;
    });
  }

  function findDocumentByMemo(year, slug) {
    const targetYear = Number(year);
    const targetKey = memoSlugKey(slug);
    if (!Number.isInteger(targetYear) || !targetKey) return Promise.resolve(null);
    return getCatalog().then((records) => {
      const found = records.find(
        (doc) => Number(doc.year) === targetYear && memoSlugKey(memoNumber(doc)) === targetKey,
      );
      return found || null;
    });
  }

  function getDocument(id) {
    if (documents.has(id)) return documents.get(id);
    const promise = api
      .getDocument(id)
      .catch((err) => {
        documents.delete(id);
        throw err;
      });
    documents.set(id, promise);
    if (documents.size > 40) {
      const oldest = documents.keys().next().value;
      if (oldest !== id) documents.delete(oldest);
    }
    return promise;
  }

  function probeMcp() {
    if (mcpValue) return Promise.resolve(mcpValue);
    if (!mcpPromise) {
      mcpPromise = api
        .probeMcp()
        .then((value) => {
          mcpValue = value;
          return value;
        })
        .catch((err) => {
          mcpPromise = null;
          throw err;
        });
    }
    return mcpPromise;
  }

  return {
    getDiscovery,
    peekDiscovery: () => discoveryValue,
    getCatalog,
    listDocuments,
    peekCategoryCount,
    loadCategoryCount,
    peekCategoryDocs,
    loadCategoryDocs,
    peekYearCount,
    loadYearCount,
    loadYearDocs,
    findDocumentByMemo,
    getDocument,
    probeMcp,
  };
}
