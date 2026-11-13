import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { groupHeading, type GroupHeading } from "@/lib/group-text";

// A group of exercises done back to back (issue 146, ADR 0022): a light blue frame with the letter, the name (superset, triset or
// circuit), the rounds and the one rest after each round, and the exercises of the group inside it, each with its number (A1, A2).
// It frames what is PRESCRIBED. Nothing here is a score: the letter is a name, not a grade.

export function GroupCard({ group, children, id }: { group: GroupHeading; children: ReactNode; id?: string }) {
  const t = useTranslations("Groups");
  return (
    <section aria-label={groupHeading(t, group)} id={id} className="my-1 flex min-w-0 flex-col gap-1 rounded-3xl bg-tint p-2 text-ink sm:p-3">
      <div className="flex items-start gap-3 px-2 pt-2">
        <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-navy font-display text-base font-bold text-surface">
          {group.label}
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-row font-semibold text-ink [overflow-wrap:anywhere]">{groupHeading(t, group)}</p>
          <p className="text-sm text-ink">{t("intro")}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

/** A1, A2: the place of an exercise inside its group. The words for assistive technology say what the letters mean */
export function PositionTag({ label, position }: { label: string; position: number }) {
  const t = useTranslations("Groups");
  return (
    <span className="inline-flex shrink-0 items-center rounded-lg bg-surface px-2 py-0.5 font-display text-sm font-bold tabular-nums text-navy">
      <span className="sr-only">{t("positionName", { position, label })}: </span>
      <span aria-hidden="true">{t("position", { label, position })}</span>
    </span>
  );
}
