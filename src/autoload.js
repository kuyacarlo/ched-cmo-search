// Infinite-scroll helper: triggers loading when a sentinel nears the viewport,
// then re-observes after each page so short pages keep filling.
export function observeAutoload(target, { canLoad, onLoad, rootMargin = '320px 0px' } = {}) {
  if (!target || typeof IntersectionObserver !== 'function') {
    return { stop() {}, recheck() {} };
  }

  let running = false;
  let stopped = false;

  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void trigger();
    },
    { rootMargin },
  );

  async function trigger() {
    if (running || stopped || !canLoad()) return;
    running = true;
    try {
      await onLoad();
    } catch {
      // The view surfaces its own error state; retry happens on next scroll.
    } finally {
      running = false;
    }
    if (!stopped) recheck();
  }

  function recheck() {
    if (stopped) return;
    observer.unobserve(target);
    observer.observe(target);
  }

  observer.observe(target);

  return {
    recheck,
    stop() {
      stopped = true;
      observer.disconnect();
    },
  };
}
