/**
 * Keeps the field that gets the keyboard focus clear of a sticky save bar. A browser does not scroll a field that is on screen but
 * under the bar (it counts as visible), so this scrolls the page just enough. It does nothing when the bar is not sticky (a desktop,
 * a short viewport) or when the field is inside the bar. With a visual viewport (an on screen keyboard, pinch zoom) the limit is the
 * lower of the top of the bar and the bottom of what is really visible. Returns true when it scrolled.
 */
export function keepClearOfBar(target: Element, bar: Element | null, view: Window = window): boolean {
  if (!bar || bar.contains(target) || view.getComputedStyle(bar).position !== "sticky") return false;
  const field = target.getBoundingClientRect();
  const box = bar.getBoundingClientRect();
  const visual = view.visualViewport;
  const limit = visual ? Math.min(box.top, visual.offsetTop + visual.height) : box.top;
  if (field.bottom <= limit - 8 || field.top >= box.bottom) return false;
  view.scrollBy({ top: field.bottom - limit + 16, behavior: "instant" });
  return true;
}
