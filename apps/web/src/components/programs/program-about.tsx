import { useLocale, useTranslations } from "next-intl";
import { deleteProgramAction } from "@/app/actions/programs";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TextLink } from "@/components/ui/text-link";
import { formatDayMonth } from "@/lib/format";

type Props = {
  programId: string;
  name: string;
  status: "draft" | "active" | "finished";
  weeks: number;
  /** Sessions in the week that is shown, null when that week could not be read */
  sessionsInWeek: number | null;
  startsOn: string | null;
  endsOn: string | null;
};

/**
 * The facts of a program, a link to the maxes the loads come from, and Remove behind a confirmation. Removing is a plain `details`
 * with a form inside: no script, the keyboard and screen readers know it. The confirmation names the program and says what is kept.
 */
export function ProgramAbout({ programId, name, status, weeks, sessionsInWeek, startsOn, endsOn }: Props) {
  const t = useTranslations("Programs.program");
  const locale = useLocale();
  return (
    <Card level="secondary" as="aside">
      <h2 className="text-card font-semibold text-ink">{t("aboutTitle")}</h2>
      <dl className="flex flex-col">
        <Row label={t("duration")} value={t("weeksCount", { count: weeks })} />
        {sessionsInWeek !== null ? <Row label={t("frequency")} value={t("sessionsPerWeek", { count: sessionsInWeek })} /> : null}
        <Row label={t("loads")} value={t("loadsValue")} />
        {startsOn ? <Row label={status === "draft" ? t("plannedStart") : t("started")} value={formatDayMonth(startsOn, locale)} /> : null}
        {status === "finished" && endsOn ? <Row label={t("ended")} value={formatDayMonth(endsOn, locale)} /> : null}
      </dl>
      <TextLink href="/app/maxes">{t("seeMaxes")}</TextLink>
      <details className="group border-t border-gray/25 pt-2">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-royal underline" aria-label={t("deleteNamed", { name })}>
          {t("delete")}
        </summary>
        <form action={deleteProgramAction} className="mt-2 flex flex-col gap-3">
          <p className="text-base text-ink">{t("deleteWarning")}</p>
          <input type="hidden" name="programId" value={programId} />
          <Button type="submit" variant="danger" className="max-sm:w-full">
            {t("confirmDelete", { name })}
          </Button>
        </form>
      </details>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-gray/25 py-2.5">
      <dt className="text-sm text-gray">{label}</dt>
      <dd className="min-w-0 text-right text-base font-semibold text-ink [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}
