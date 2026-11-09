import type { ElementType, ReactNode } from "react";

export type CardTone = "surface" | "navy" | "royal" | "dashed";
/** The three levels of the page anatomy: one primary per screen, secondary for content, quiet for lists */
export type CardLevel = "primary" | "secondary" | "quiet";

const base = "card-lift flex flex-col gap-3 rounded-3xl p-6 sm:p-7";

// Text colours of each tone, all documented in the contrast table of ADR 0014
const tones: Record<CardTone, string> = {
  surface: "bg-surface text-gray",
  navy: "bg-navy text-stone",
  royal: "bg-royal text-surface",
  dashed: "border-2 border-dashed border-royal text-gray",
};

// The levels of ADR 0014, "Page anatomy". None of them moves: no hover lift, no transition.
const levels: Record<CardLevel, string> = {
  // Navy, 28 px radius, at most one per screen. `on-dark` turns the focus ring light. Surface on navy 15.07 to 1
  primary: "on-dark flex min-w-0 flex-col gap-5 rounded-[28px] bg-navy p-5 text-surface sm:p-6",
  // Surface with a thin border, 24 px radius. Ink on surface 16.88 to 1, gray on surface for support text
  secondary: "flex min-w-0 flex-col gap-4 rounded-3xl border border-gray/25 bg-surface p-5 text-ink sm:p-6",
  // No fill and no box: only a hairline above, rows with a hairline below (`quietRowClass`). Gray on stone 6.97 to 1
  quiet: "flex min-w-0 flex-col border-t border-gray/25 text-gray",
};

/** A row of a quiet card: a hairline under it, 72 px at least when it holds a title and a line */
export const quietRowClass = "flex min-h-18 items-center gap-4 border-b border-gray/25 px-1 py-3";

/**
 * A rounded block. Pass `as` for the right element, an `article` by default.
 * With `level` it is a card of the page anatomy (primary, secondary or quiet), a `div` by default, and `tone` is ignored.
 * Without it, it is the lifted card of the public home page.
 */
export function Card({ tone = "surface", level, as, className = "", children }: { tone?: CardTone; level?: CardLevel; as?: ElementType; className?: string; children: ReactNode }) {
  const Tag = as ?? (level ? "div" : "article");
  return <Tag className={`${level ? levels[level] : `${base} ${tones[tone]}`} ${className}`}>{children}</Tag>;
}
