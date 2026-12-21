export const TABLE_SCROLL_HINT = "Scroll sideways for more columns.";

export function tableScrollState(metrics = {}) {
  const scrollLeft = Number(metrics.scrollLeft) || 0;
  const clientWidth = Number(metrics.clientWidth) || 0;
  const scrollWidth = Number(metrics.scrollWidth) || 0;
  const overflow = scrollWidth - clientWidth;
  const overflowing = overflow > 1;
  const atStart = scrollLeft <= 1;
  const atEnd = !overflowing || scrollLeft >= overflow - 1;
  return {
    overflowing,
    canScrollLeft: overflowing && !atStart,
    canScrollRight: overflowing && !atEnd,
  };
}

function applyTableScrollState(frame) {
  const scroller = frame.querySelector(".table-scroll");
  const hint = frame.querySelector(".table-scroll-hint");
  if (!scroller) return;
  const state = tableScrollState(scroller);
  frame.classList.toggle("is-overflowing", state.overflowing);
  frame.classList.toggle("can-scroll-left", state.canScrollLeft);
  frame.classList.toggle("can-scroll-right", state.canScrollRight);
  if (hint) hint.hidden = !state.overflowing;
}

export function bindTableScrollCues(root = globalThis.document) {
  if (!root || typeof root.querySelectorAll !== "function") return () => {};
  const frames = [...root.querySelectorAll(".table-frame")];
  const cleanups = [];

  for (const frame of frames) {
    const scroller = frame.querySelector(".table-scroll");
    if (!scroller) continue;
    const update = () => applyTableScrollState(frame);
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
    if (observer) {
      observer.observe(scroller);
      const table = scroller.querySelector("table");
      if (table) observer.observe(table);
    }
    cleanups.push(() => {
      scroller.removeEventListener("scroll", update);
      if (observer) observer.disconnect();
    });
  }

  const onResize = () => {
    for (const frame of frames) applyTableScrollState(frame);
  };
  if (typeof globalThis.addEventListener === "function") {
    globalThis.addEventListener("resize", onResize);
    cleanups.push(() => globalThis.removeEventListener("resize", onResize));
  }

  return () => {
    for (const stop of cleanups) stop();
  };
}
