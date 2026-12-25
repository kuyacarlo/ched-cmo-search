// 404 screen for unknown routes.
export function mountNotFound(root) {
  root.innerHTML = `
    <section class="wrap not-found">
      <span class="eyebrow">404</span>
      <h1 class="display">Page not found.</h1>
      <p class="lede">That page is not part of CHED CMO Search.</p>
      <div class="not-found-actions">
        <a href="/" class="btn-primary">Browse memorandum orders</a>
        <a href="/full-text" class="btn-outline">Search full text</a>
      </div>
    </section>
  `;
  return () => {};
}
