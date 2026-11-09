/** The few parts of a `details` element the behaviour touches, so it can be tested without a browser */
export type DisclosureParts = {
  details: { open: boolean; contains(node: unknown): boolean };
  summary: { focus(): void };
};

type Handler = (event: Event) => void;
type Listeners = { addEventListener(type: string, handler: Handler): void; removeEventListener(type: string, handler: Handler): void };

/**
 * The extra behaviour of a disclosure built on `details` and `summary`, which already opens, closes and works without
 * script. Escape closes it and returns the focus to the trigger, and a press or a tap outside closes it. Returns the
 * function that removes the listeners.
 */
export function attachDisclosure(parts: DisclosureParts, doc: Listeners) {
  const onKeyDown = (event: Event) => {
    if ((event as KeyboardEvent).key !== "Escape" || !parts.details.open) return;
    parts.details.open = false;
    parts.summary.focus();
  };
  const onPointerDown = (event: Event) => {
    if (parts.details.open && !parts.details.contains(event.target)) parts.details.open = false;
  };
  doc.addEventListener("keydown", onKeyDown);
  doc.addEventListener("pointerdown", onPointerDown);
  return () => {
    doc.removeEventListener("keydown", onKeyDown);
    doc.removeEventListener("pointerdown", onPointerDown);
  };
}

/** True when the focus moved to something outside the disclosure. No related target (a click on plain text) is not leaving it */
export function focusLeft(parts: { details: { contains(node: unknown): boolean } }, related: unknown): boolean {
  return related !== null && related !== undefined && !parts.details.contains(related);
}

/**
 * Opens the `details` the address points at, for a link such as `#change-email` that targets a closed one. Some browsers do not open it
 * on their own. Returns true when it opened one. Anything that is not a `details` is left alone.
 */
export function openHashTarget(hash: string, find: (id: string) => object | null): boolean {
  let id = hash.replace(/^#/, "");
  try {
    id = decodeURIComponent(id);
  } catch {
    return false;
  }
  if (id === "") return false;
  const target = find(id);
  if (!target || !("open" in target) || typeof target.open !== "boolean") return false;
  target.open = true;
  return true;
}
