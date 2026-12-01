// One shared page scroll lock for drawers, search, the gallery and filters.
// Each overlay used to set body.style.overflow itself, so closing one while another was still open
// (or two effects racing during navigation) could leave the page unscrollable or unlocked too early.
// A counter keeps the page locked until the last overlay closes.

let count = 0;

/** Locks page scrolling and returns the matching unlock function (safe to call more than once). */
export function lockScroll(): () => void {
  if (typeof document === "undefined") return () => {};
  count += 1;
  if (count === 1) document.documentElement.dataset.scrollLocked = "";
  let released = false;
  return () => {
    if (released) return;
    released = true;
    count = Math.max(0, count - 1);
    if (count === 0) delete document.documentElement.dataset.scrollLocked;
  };
}
