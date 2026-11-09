import type { ReactNode } from "react";

// The cards of the My account page (issue 136, ADR 0019): white (the token `paper`) with a thin border and no shadow, on the white page.
// Ink on paper 21 to 1, gray on paper 7.9 to 1, both in the contrast test. The class strings are whole literals so the scan tests can read them.
export const accountCardClass = "flex min-w-0 flex-col gap-6 rounded-3xl border border-gray/25 bg-paper p-5 text-ink sm:p-7";
export const accountCardTitleClass = "border-b border-gray/25 pb-4 text-section font-semibold tracking-tight text-ink";
/** A line of a card: a small gray label above and the value in ink under it */
export const accountRowLabelClass = "text-sm text-gray";

/**
 * A card of the account page: a `section` named by its title (an h2). `id` is required and unique in the page, the heading is
 * `{id}-title`. The id also works as an anchor for the links of the avatar menu, so a card can be linked to, and it keeps the
 * title clear of the top bar when the browser scrolls to it.
 */
export function AccountCard({ id, title, children }: { id: string; title: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`${accountCardClass} scroll-mt-6`}>
      <h2 id={`${id}-title`} className={accountCardTitleClass}>
        {title}
      </h2>
      {children}
    </section>
  );
}
