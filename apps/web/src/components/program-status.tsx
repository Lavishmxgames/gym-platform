export type ProgramStatusValue = "draft" | "active" | "finished";

const base = "inline-flex min-h-8 items-center gap-2 self-start rounded-full px-3 text-sm font-semibold";

// Each state has its own shape and icon, so it is never told by colour alone. The pairs are the ones of the design
// tokens in ADR 0014: royal on stone, ink on sky, stone on navy
const styles: Record<ProgramStatusValue, string> = {
  draft: "border-[1.5px] border-dashed border-royal text-royal",
  active: "bg-accent text-on-accent",
  finished: "bg-navy text-stone",
};

const paths: Record<ProgramStatusValue, string> = {
  // A pencil
  draft: "M3 13l.8-3L10.5 3.3a1.4 1.4 0 0 1 2 0l.2.2a1.4 1.4 0 0 1 0 2L6 12.2z",
  // A check mark
  active: "M3 8.5l3.2 3L13 4.5",
  // A flag
  finished: "M4 14V2.5M4 3h8l-1.8 2.8L12 8.6H4",
};

/** The state of a program with an icon and a word. The word comes from the caller so it goes through i18n. */
export function ProgramStatus({ status, children }: { status: ProgramStatusValue; children: string }) {
  return (
    <span data-status={status} className={`${base} ${styles[status]}`}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d={paths[status]} />
      </svg>
      {children}
    </span>
  );
}
