// Shared cache/state for the app. One small module owns discovery, per-category
// and per-year counts, representative lists, document bodies, and the MCP probe.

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

  function getDiscovery() {
    if (discoveryValue) return Promise.resolve(discoveryValue);
    if (!discoveryPromise) {
      discoveryPromise = api
        .discovery()
        .then((value) => {
          discoveryValue = value;
          return value;
        })
        .catch((err) => {
          discoveryPromise = null;
          throw err;
        });
    }
    return discoveryPromise;
  }

  function peekCategoryCount(slug) {
    return categoryCountValues.has(slug) ? categoryCountValues.get(slug) : null;
  }

  function loadCategoryCount(slug) {
    if (categoryCountValues.has(slug)) return Promise.resolve(categoryCountValues.get(slug));
    return memo(categoryCounts, slug, () =>
      api.listDocuments({ category: slug, limit: 1 }).then((res) => res.meta.total),
    ).then((total) => {
      categoryCountValues.set(slug, total);
      return total;
    });
  }

  function peekCategoryDocs(slug) {
    return categoryDocValues.has(slug) ? categoryDocValues.get(slug) : null;
  }

  function loadCategoryDocs(slug, limit = 3) {
    if (categoryDocValues.has(slug)) return Promise.resolve(categoryDocValues.get(slug));
    return memo(categoryDocs, slug, () =>
      api.listDocuments({ category: slug, limit }).then((res) => res.items),
    ).then((items) => {
      categoryDocValues.set(slug, items);
      return items;
    });
  }

  function peekYearCount(year) {
    return yearCountValues.has(year) ? yearCountValues.get(year) : null;
  }

  function loadYearCount(year) {
    if (yearCountValues.has(year)) return Promise.resolve(yearCountValues.get(year));
    return memo(yearCounts, year, () =>
      api.listDocuments({ year, limit: 1 }).then((res) => res.meta.total),
    ).then((total) => {
      yearCountValues.set(year, total);
      return total;
    });
  }

  function loadYearDocs(year, limit = 4) {
    const key = `${year}:${limit}`;
    if (yearlyDocValues.has(key)) return Promise.resolve(yearlyDocValues.get(key));
    return memo(yearDocs, key, () =>
      api.listDocuments({ year, limit }).then((res) => res.items),
    ).then((items) => {
      yearlyDocValues.set(key, items);
      return items;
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
    peekCategoryCount,
    loadCategoryCount,
    peekCategoryDocs,
    loadCategoryDocs,
    peekYearCount,
    loadYearCount,
    loadYearDocs,
    getDocument,
    probeMcp,
  };
}
