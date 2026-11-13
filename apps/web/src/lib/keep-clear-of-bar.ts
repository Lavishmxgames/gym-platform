/**
 * Keeps the field that gets the keyboard focus clear of a sticky save bar. A browser does not scroll a field that is on screen but
 * under the bar (it counts as visible), so this scrolls the page just enough. It does nothing when the bar is not sticky (a desktop,
 * a short viewport) or when the field is inside the bar. With a visual viewport (an on screen keyboard, pinch zoom) the limit is the
 * lower of the top of the bar and the bottom of what is really visible. Returns true when it scrolled.
 * With `reveal` the target is something that must be seen, such as a safety notice: one that sits below the bar, or below the visible
 * part, counts as covered too, and the page scrolls just enough to bring its bottom above the bar. Without it a target below the bar
 * is left to the browser, which scrolls to a field that takes the focus.
 */
export function keepClearOfBar(target: Element, bar: Element | null, view: Window = window, reveal = false): boolean {
  if (!bar || bar.contains(target) || view.getComputedStyle(bar).position !== "sticky") return false;
  const field = target.getBoundingClientRect();
  const box = bar.getBoundingClientRect();
  const visual = view.visualViewport;
  const limit = visual ? Math.min(box.top, visual.offsetTop + visual.height) : box.top;
  if (field.bottom <= limit - 8 || (!reveal && field.top >= box.bottom)) return false;
  view.scrollBy({ top: field.bottom - limit + 16, behavior: "instant" });
  return true;
}
