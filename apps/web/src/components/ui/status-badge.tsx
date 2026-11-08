import type { ReactNode } from "react";

export type Status = "available" | "soon";

const base = "inline-flex min-h-8 items-center gap-2 self-start rounded-full px-3 text-sm font-semibold";

const styles: Record<Status, string> = {
  // Ink on sky 7.90 to 1
  available: "bg-accent text-on-accent",
  // Dashed outline plus a clock: a state is never told by colour alone. Royal on stone 8.31 to 1
  soon: "border-[1.5px] border-dashed border-royal text-royal",
};

/** A state with an icon and a word. The word comes from the caller so it goes through i18n */
export function StatusBadge({ status, children }: { status: Status; children: ReactNode }) {
  return (
    <span data-status={status} className={`${base} ${styles[status]}`}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        {status === "available" ? <path d="M3 8.5l3.2 3L13 4.5" /> : <path d="M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5v3.4l2 1.2" />}
      </svg>
      {children}
    </span>
  );
}
