import type { ReactNode } from "react";

export type ChipState = "done" | "pending" | "partial" | "missed" | "active" | "draft";
export type ChipTone = "dark" | "tint" | "light";
/** The states a day of the week can show: the chip states plus a day of rest */
export type IconState = ChipState | "rest";

// Six different shapes: a check, a clock, a circle cut in half, a bar across a circle, a play arrow and a plain dash
const ICONS: Record<IconState, string> = {
  done: "M3 8.5l3.2 3L13 4.5",
  pending: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5v3.4l2 1.2",
  missed: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM5.5 8h5",
  partial: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 2.5v11",
  active: "M5.5 3.5v9l7-4.5z",
  rest: "M4.5 8h7",
  // A pencil: a program that is still being written
  draft: "M3 13l.8-3L10.5 3.3a1.4 1.4 0 0 1 2 0l.2.2a1.4 1.4 0 0 1 0 2L6 12.2z",
};

/** The icon of a state, hidden from assistive technology: the word next to it says the same thing */
export function StatusIcon({ state, size = 16, className = "" }: { state: IconState; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={`shrink-0 ${className}`}>
      <path d={ICONS[state]} />
    </svg>
  );
}

const base = "inline-flex min-h-7 items-center gap-1.5 self-start whitespace-nowrap rounded-full px-3 text-sm font-semibold";

// Each pair is in the contrast table of ADR 0014. Shape: done is filled, pending is a dashed outline, missed a plain outline,
// partial a light fill, active (a workout in progress) is the strongest fill of the tone
const styles: Record<ChipTone, Record<ChipState, string>> = {
  // On navy: ink on surface, tint on navy, ink on sky
  dark: { done: "bg-surface text-ink", pending: "border-[1.5px] border-dashed border-sky text-tint", missed: "border-[1.5px] border-tint text-tint", partial: "bg-tint text-navy", active: "bg-accent text-on-accent", draft: "border-[1.5px] border-dashed border-sky text-tint" },
  // On tint: surface on navy, navy on tint
  tint: { done: "bg-navy text-surface", pending: "border-[1.5px] border-dashed border-navy text-navy", missed: "border-[1.5px] border-navy text-navy", partial: "bg-surface text-navy", active: "bg-navy text-surface", draft: "border-[1.5px] border-dashed border-navy text-navy" },
  // On stone and surface: ink on sky, navy on stone, gray on stone
  light: { done: "bg-accent text-on-accent", pending: "border-[1.5px] border-dashed border-navy text-navy", missed: "border-[1.5px] border-gray text-gray", partial: "bg-tint text-navy", active: "bg-navy text-surface", draft: "border-[1.5px] border-dashed border-navy text-navy" },
};

/**
 * A state told with an icon, a word and a shape, never by colour alone. The word comes from the caller (i18n).
 * There is no red or green of judgment: a missed day is an outline and a minus, not an alarm.
 */
export function StatusChip({ state, tone = "light", children }: { state: ChipState; tone?: ChipTone; children: ReactNode }) {
  return (
    <span data-state={state} className={`${base} ${styles[tone][state]}`}>
      <StatusIcon state={state} />
      {children}
    </span>
  );
}
