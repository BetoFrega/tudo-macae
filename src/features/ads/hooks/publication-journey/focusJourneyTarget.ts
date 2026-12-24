/** Below the root `scroll-padding-top`, which keeps targets clear of the sticky header. */
export function focusJourneyTarget(id: string) {
  requestAnimationFrame(() => {
    const target = document.getElementById(id);
    if (!target) return;
    target.focus({ preventScroll: true });
    const inset = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    const bounds = target.getBoundingClientRect();
    if (bounds.top < inset || bounds.bottom > window.innerHeight) target.scrollIntoView({ block: "start", behavior: "instant" });
  });
}
