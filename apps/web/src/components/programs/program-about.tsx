import { useLocale, useTranslations } from "next-intl";
import { deleteProgramAction } from "@/app/actions/programs";
import { ConfirmAction } from "@/components/confirm-action";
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
  const tc = useTranslations("ConfirmRemove");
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
      <ConfirmAction
        action={deleteProgramAction}
        fields={{ programId }}
        cancelLabel={tc("cancel")}
        summaryClass="inline-flex min-h-11 cursor-pointer list-none items-center font-semibold text-royal underline [&::-webkit-details-marker]:hidden"
        className="group border-t border-gray/25 pt-2"
        formClass="mt-2 flex flex-col gap-3"
        trigger={
          <span className="group-open:hidden">
            <span aria-hidden="true">{t("delete")}</span>
            <span className="sr-only">{t("deleteNamed", { name })}</span>
          </span>
        }>
        <p className="text-base text-ink">{t("deleteWarning")}</p>
        <Button type="submit" variant="danger" className="max-sm:w-full">
          {t("confirmDelete", { name })}
        </Button>
      </ConfirmAction>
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
