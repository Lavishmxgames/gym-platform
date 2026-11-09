import { useLocale, useTranslations } from "next-intl";
import { ProgramStatus } from "@/components/program-status";
import { BlockError } from "@/components/ui/block-error";
import { Card } from "@/components/ui/card";
import { ChevronIcon } from "@/components/ui/icons";
import { Section } from "@/components/ui/section";
import { TextLink } from "@/components/ui/text-link";
import { Link } from "@/i18n/navigation";
import { formatDayMonth } from "@/lib/format";
import type { ActiveProgramModel, ListProgram, Loaded, ProgramListModel } from "./types";

/**
 * The three blocks of the program list. The active program is the one primary card of the screen, drafts are quiet rows, and
 * finished programs sit in a native `details` that is closed by default (no script, the keyboard and screen readers know it).
 * A program is told by name and facts, never by colour alone. Page anatomy of ADR 0014.
 */
export function ProgramList({ model }: { model: Loaded<ProgramListModel> }) {
  const t = useTranslations("Programs.list");
  if (!model.ok) {
    return (
      <Section id="programs" title={t("listTitle")}>
        <Card level="secondary">
          <BlockError message={t("error")} retry={t("retry")} href="/app/programs" />
        </Card>
      </Section>
    );
  }
  const { active, drafts, finished } = model.value;
  if (active === null && drafts.length === 0 && finished.length === 0) return <EmptyList />;
  return (
    <>
      <Section id="active" title={t("activeTitle")} subtitle={t("activeHelp")}>
        {active ? <ActiveCard model={active} /> : <NoActive hasDrafts={drafts.length > 0} />}
      </Section>
      {drafts.length > 0 ? (
        <Section id="drafts" title={t("draftsTitle")} subtitle={t("draftsHelp")}>
          <Rows programs={drafts} />
        </Section>
      ) : null}
      {finished.length > 0 ? <FinishedRows programs={finished} /> : null}
    </>
  );
}

/** No program at all: it says what a program is and where to start, the filled button is the one in the header */
function EmptyList() {
  const t = useTranslations("Programs.list");
  return (
    <Section id="empty" title={t("emptyTitle")}>
      <Card level="secondary">
        <p className="max-w-prose text-base text-gray">{t("emptyText")}</p>
        <TextLink href="/app/programs/import">{t("import")}</TextLink>
      </Card>
    </Section>
  );
}

function NoActive({ hasDrafts }: { hasDrafts: boolean }) {
  const t = useTranslations("Programs.list");
  return (
    <Card level="secondary">
      <p className="max-w-prose text-base text-gray">{hasDrafts ? t("noActiveDrafts") : t("noActive")}</p>
    </Card>
  );
}

function ActiveCard({ model }: { model: ActiveProgramModel }) {
  const t = useTranslations("Programs.list");
  const locale = useLocale();
  const { program, week, progress } = model;
  let weekLine: string;
  if (week.kind === "week" && week.fromStart) weekLine = t("weekOf", { week: week.position, total: week.total });
  else if (week.kind === "week") weekLine = t("weeksNoStart", { count: program.weeks });
  else if (week.kind === "upcoming") weekLine = t("startsOn", { date: formatDayMonth(week.startsOn, locale) });
  else if (week.kind === "ended") weekLine = t("weeksOver", { count: program.weeks });
  else weekLine = t("noWeeks");
  const position = week.kind === "week" && week.fromStart ? week.position : week.kind === "ended" ? program.weeks : 0;
  return (
    <Card level="primary">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <ProgramStatus status="active" tone="dark">
          {t("statusActive")}
        </ProgramStatus>
        {program.startsOn ? <p className="text-sm text-tint">{t("since", { date: formatDayMonth(program.startsOn, locale) })}</p> : null}
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="text-title-md font-bold tracking-tight text-surface [overflow-wrap:anywhere]">{program.name}</h3>
        <p className="text-base text-tint">{weekLine}</p>
      </div>
      {program.weeks > 0 ? (
        <div aria-hidden="true" className="flex gap-2">
          {Array.from({ length: program.weeks }, (_, index) => (
            <span key={index} className={`h-1.5 min-w-0 flex-1 rounded-full ${index < position ? "bg-sky" : "bg-tint/30"}`} />
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <Progress progress={progress} />
        <TextLink href={`/app/programs/${program.id}`} tone="dark" className="shrink-0">
          {t("open")}
        </TextLink>
      </div>
    </Card>
  );
}

/** Workouts done of the total and the next one. Its failure is told here, the card above it still works */
function Progress({ progress }: { progress: ActiveProgramModel["progress"] }) {
  const t = useTranslations("Programs.list");
  const locale = useLocale();
  if (!progress.ok) {
    return (
      <p className="min-w-0 text-base text-surface">
        {t("progressError")}{" "}
        <Link href="/app/programs" className="inline-flex min-h-11 items-center font-semibold text-surface underline hover:text-tint">
          {t("retry")}
        </Link>
      </p>
    );
  }
  const { done, total, next } = progress.value;
  if (total === 0) return <p className="min-w-0 text-base text-surface">{t("noLoggable")}</p>;
  const when = next
    ? next.when === "today"
      ? t("whenToday")
      : next.when === "tomorrow"
        ? t("whenTomorrow")
        : next.when === "date" && next.day
          ? t("whenDate", { date: formatDayMonth(next.day, locale) })
          : null
    : null;
  return (
    <p className="min-w-0 text-base text-surface">
      {t("done", { done, total })}{" "}
      {next ? (
        <>
          {t("next")} <strong className="font-semibold">{when ? t("nextWhen", { title: next.title, when }) : next.title}</strong>
        </>
      ) : (
        t("nothingLeft")
      )}
    </p>
  );
}

function Rows({ programs, quiet = false }: { programs: ListProgram[]; quiet?: boolean }) {
  const t = useTranslations("Programs.list");
  const locale = useLocale();
  return (
    <Card level="quiet" as="ul">
      {programs.map((program) => {
        const weeks = t("weeks", { count: program.weeks });
        const meta =
          program.status === "finished"
            ? program.endsOn
              ? t("metaFinished", { weeks, date: formatDayMonth(program.endsOn, locale) })
              : weeks
            : t("metaCreated", { weeks, date: formatDayMonth(program.createdOn, locale) });
        return (
          <li key={program.id}>
            <Link href={`/app/programs/${program.id}`} className="flex min-h-18 items-center justify-between gap-4 border-b border-gray/25 px-1 py-3 no-underline">
              <span className="flex min-w-0 flex-col">
                <span className={`text-row font-semibold [overflow-wrap:anywhere] ${quiet ? "text-gray" : "text-ink"}`}>{program.name}</span>
                <span className="text-sm text-gray">{meta}</span>
              </span>
              <span className="flex shrink-0 items-center gap-3">
                <ProgramStatus status={program.status}>{t(program.status === "draft" ? "statusDraft" : "statusFinished")}</ProgramStatus>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="shrink-0 text-gray">
                  <path d="M6 3.5L10.5 8 6 12.5" />
                </svg>
              </span>
            </Link>
          </li>
        );
      })}
    </Card>
  );
}

/** Finished programs, folded by default. The summary is the section title, a native control with a 44 px target */
function FinishedRows({ programs }: { programs: ListProgram[] }) {
  const t = useTranslations("Programs.list");
  return (
    <section aria-labelledby="finished-title" className="flex min-w-0 flex-col gap-4">
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 [&::-webkit-details-marker]:hidden">
          <h2 id="finished-title" className="text-section font-semibold tracking-tight text-ink">
            {t("finishedTitle", { count: programs.length })}
          </h2>
          <span className="inline-flex min-h-11 shrink-0 items-center gap-1.5 font-semibold text-royal">
            <span className="group-open:hidden">{t("show")}</span>
            <span className="hidden group-open:inline">{t("hide")}</span>
            <ChevronIcon />
          </span>
        </summary>
        <div className="pt-2">
          <Rows programs={programs} quiet />
        </div>
      </details>
    </section>
  );
}
