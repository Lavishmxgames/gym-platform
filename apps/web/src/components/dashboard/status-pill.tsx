import type { ReactNode } from "react";

export type PillState = "done" | "pending" | "missed" | "partial";
export type PillTone = "dark" | "tint" | "light";

// Four different shapes: a check, a clock, a bar across a circle and a circle cut in half
const ICONS: Record<PillState, string> = {
  done: "M3 8.5l3.2 3L13 4.5",
  pending: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5v3.4l2 1.2",
  missed: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM5.5 8h5",
  partial: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 2.5v11",
};

const base = "inline-flex min-h-8 items-center gap-2 self-start rounded-xl px-3 text-sm font-semibold";

// Each pair is in the contrast table of ADR 0014. Pending is a dashed outline with a clock, done is filled with a check
const styles: Record<PillTone, Record<PillState, string>> = {
  // On navy: ink on surface, tint on navy
  dark: { done: "bg-surface text-ink", pending: "border-[1.5px] border-dashed border-sky text-tint", missed: "border-[1.5px] border-tint text-tint", partial: "bg-tint text-navy" },
  // On tint: surface on navy, navy on tint
  tint: { done: "bg-navy text-surface", pending: "border-[1.5px] border-dashed border-navy text-navy", missed: "border-[1.5px] border-navy text-navy", partial: "bg-surface text-navy" },
  // On surface: ink on sky, royal on surface
  light: { done: "bg-accent text-on-accent", pending: "border-[1.5px] border-dashed border-royal text-royal", missed: "border-[1.5px] border-gray text-gray", partial: "bg-tint text-navy" },
};

/** A state told with an icon and a word, never by colour alone. The word comes from the caller (i18n) */
export function StatusPill({ state, tone, children }: { state: PillState; tone: PillTone; children: ReactNode }) {
  return (
    <span data-state={state} className={`${base} ${styles[tone][state]}`}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d={ICONS[state]} />
      </svg>
      {children}
    </span>
  );
}
