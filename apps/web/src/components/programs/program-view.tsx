import { useLocale, useTranslations } from "next-intl";
import { cellStyles, icons, todayRing } from "@/components/dashboard/week-strip";
import { BlockError } from "@/components/ui/block-error";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Section } from "@/components/ui/section";
import { StatusChip, StatusIcon } from "@/components/ui/status-chip";
import { Link } from "@/i18n/navigation";
import { formatDayMonth } from "@/lib/format";
import type { BlockSummary, DayCell, Loaded, SessionSummary, WeekChoice, WeekContextModel, WeekModel } from "./types";

// The body of the program page: week picker, the seven days, one day at a time and the context of the week. Everything is a link
// with the week and the day in the address, so it is rendered on the server and works without a script.

/** The weeks of the program as cards. The selected one is filled navy, the one that is going on now says so in words */
export function WeekPicker({ programId, weeks, selected }: { programId: string; weeks: WeekChoice[]; selected: number | undefined }) {
  const t = useTranslations("Programs.program");
  const locale = useLocale();
  return (
    <Section id="weeks" title={t("weeksTitle")}>
      <nav aria-label={t("weeksLabel")}>
        <ul className="flex flex-wrap gap-2">
          {weeks.map((week) => {
            const isSelected = week.number === selected;
            return (
              <li key={week.number}>
                <Link
                  href={`/app/programs/${programId}?week=${week.number}`}
                  aria-current={isSelected ? "page" : undefined}
                  aria-label={week.current ? t("weekNamedCurrent", { number: week.number }) : week.start ? t("weekNamedStart", { number: week.number, date: formatDayMonth(week.start, locale) }) : t("weekNamed", { number: week.number })}
                  className={`flex min-h-14 min-w-18 flex-col items-center justify-center rounded-2xl px-3 py-1.5 no-underline ${isSelected ? "bg-navy text-surface hover:text-surface" : "border border-gray/25 bg-surface text-ink"}`}>
                  <span aria-hidden="true" className="font-display text-card font-bold leading-6">
                    {week.number}
                  </span>
                  <span aria-hidden="true" className="text-sm leading-5">
                    {week.current ? t("weekCurrent") : week.start ? formatDayMonth(week.start, locale) : t("weekShort")}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </Section>
  );
}

const plannedStyle = "border border-gray bg-surface text-ink";

/** The seven days of the selected week. Shape and icon tell the state, never the colour alone, and a line under the strip says it in words */
export function DayStrip({ programId, week, model }: { programId: string; week: number; model: Loaded<WeekModel> }) {
  const t = useTranslations("Programs.program");
  const locale = useLocale();
  if (!model.ok) return null;
  const { days, range } = model.value;
  const list = new Intl.ListFormat(locale, { type: "conjunction", style: "long" });
  // The states that are on the strip, each with its icon and word, so the shapes can be read without guessing
  const legend = (["done", "today", "pending", "missed", "rest"] as const).filter((status) => days.some((entry) => entry.status === status));
  return (
    <Section id="days" title={t("daysTitle")} subtitle={range ? t("range", { from: formatDayMonth(range.from, locale), to: formatDayMonth(range.to, locale) }) : undefined}>
      <nav aria-label={t("daysLabel")} className="flex flex-col gap-3">
        <ol className="grid grid-cols-7 gap-1">
          {days.map((entry) => (
            <li key={entry.weekday} className="min-w-0">
              <Link
                href={`/app/programs/${programId}?week=${week}&day=${entry.weekday}`}
                aria-current={entry.selected ? "page" : undefined}
                aria-label={dayLabel(entry, t, list)}
                className={`flex min-h-19 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-0.5 py-1.5 no-underline ${entry.status === "planned" ? plannedStyle : cellStyles[entry.status as keyof typeof cellStyles]} ${entry.selected ? todayRing : ""} ${entry.status === "today" ? "hover:text-surface" : ""}`}>
                {/* A dated day shows its letter and its number, an undated one (a draft) shows its short name instead of a number that would look like a date */}
                <span aria-hidden="true" className="text-sm font-semibold leading-4">
                  {entry.number === null ? "" : entry.narrow}
                </span>
                <span aria-hidden="true" className="font-display text-xl font-bold leading-[22px]">
                  {entry.number ?? entry.name.slice(0, 3)}
                </span>
                {entry.status === "planned" ? <span aria-hidden="true" className="h-4" /> : <StatusIcon state={icons[entry.status as keyof typeof icons]} />}
              </Link>
            </li>
          ))}
        </ol>
        {legend.length > 0 ? (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray">
            {legend.map((status) => (
              <li key={status} className="inline-flex items-center gap-1.5">
                <StatusIcon state={icons[status]} size={14} />
                {t(`state.${status}`)}
              </li>
            ))}
          </ul>
        ) : null}
      </nav>
    </Section>
  );
}

function dayLabel(entry: DayCell, t: (key: string, values?: Record<string, string | number>) => string, list: Intl.ListFormat): string {
  const state = entry.status === "planned" ? "" : `, ${t(`state.${entry.status}`)}`;
  const titles = entry.titles.length > 0 ? `, ${list.format(entry.titles)}` : "";
  return `${entry.name}${entry.number !== null ? ` ${entry.number}` : ""}${state}${titles}`;
}

/** The selected day: its date and, for each session, a card with its blocks and the link that opens it */
export function DayDetail({ model, programId }: { model: Loaded<WeekModel>; programId: string }) {
  const t = useTranslations("Programs.program");
  if (!model.ok) {
    return (
      <Section id="day" title={t("dayTitle")}>
        <Card level="secondary">
          <BlockError message={t("weekError")} retry={t("retry")} href={`/app/programs/${programId}`} />
        </Card>
      </Section>
    );
  }
  const { selected } = model.value;
  return (
    <Section id="day" title={selected.name} subtitle={selected.isToday ? t("today") : undefined}>
      {selected.sessions.length === 0 ? (
        <Card level="secondary">
          <p className="text-base text-gray">{t("restDay")}</p>
        </Card>
      ) : (
        selected.sessions.map((session) => <SessionCard key={session.id} session={session} programId={programId} />)
      )}
    </Section>
  );
}

const stateWords = { done: "stateDone", pending: "statePending", missed: "stateMissed" } as const;
const stateChips = { done: "done", pending: "pending", missed: "missed" } as const;

function SessionCard({ session, programId }: { session: SessionSummary; programId: string }) {
  const t = useTranslations("Programs.program");
  return (
    <Card level="secondary" as="article">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 className="text-card font-semibold text-ink [overflow-wrap:anywhere]">{session.title}</h3>
        {session.state ? <StatusChip state={stateChips[session.state]}>{t(stateWords[session.state])}</StatusChip> : null}
      </div>
      {session.blocks.length === 0 ? (
        <p className="text-base text-gray">{t("noBlocks")}</p>
      ) : (
        <ol className="flex flex-col border-t border-gray/25">
          {session.blocks.map((block) => (
            <BlockRow key={block.id} block={block} />
          ))}
        </ol>
      )}
      <Button href={`/app/programs/${programId}/sessions/${session.id}`} variant="secondary" className="self-start max-sm:w-full">
        {t("openSession")}
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="ml-1.5 shrink-0">
          <path d="M6 3.5L10.5 8 6 12.5" />
        </svg>
      </Button>
    </Card>
  );
}

export function BlockRow({ block }: { block: BlockSummary }) {
  const t = useTranslations("Programs.program");
  const locale = useLocale();
  const parts = [block.exercises > 0 ? t("exercises", { count: block.exercises }) : null, block.notes > 0 ? t("notes", { count: block.notes }) : null, (block.groups ?? 0) > 0 ? t("groups", { count: block.groups ?? 0 }) : null].filter((part): part is string => part !== null);
  const summary = parts.length > 0 ? new Intl.ListFormat(locale, { type: "conjunction", style: "long" }).format(parts) : t("emptyBlock");
  return (
    <li className="flex items-center gap-3 border-b border-gray/25 py-3">
      <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-tint font-display text-base font-bold text-navy">
        {block.number}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-row font-semibold text-ink [overflow-wrap:anywhere]">
          <span className="sr-only">{t("blockNumber", { number: block.number })} </span>
          {block.label}
        </span>
        <span className="text-sm text-gray">{block.minutes !== null ? `${summary}, ${t("minutes", { minutes: block.minutes })}` : summary}</span>
      </span>
    </li>
  );
}

/** What the week says about itself: its phase, label, note, the running target and the core level. Only what exists is shown */
export function WeekContext({ model, programId }: { model: Loaded<WeekModel>; programId: string }) {
  const t = useTranslations("Programs.program");
  if (!model.ok) return null;
  const context: WeekContextModel = model.value.context;
  const phase = context.phase.ok ? context.phase.value : null;
  const empty = !phase && context.phase.ok && !context.label && !context.notes && context.runKm === null && context.coreLevel === null;
  if (empty) return null;
  return (
    <Section id="context" title={t("contextTitle", { number: model.value.number })}>
      <Card level="secondary">
        {!context.phase.ok ? <BlockError message={t("phaseError")} retry={t("retry")} href={`/app/programs/${programId}?week=${model.value.number}`} /> : null}
        {context.label ? <p className="text-row font-semibold text-ink [overflow-wrap:anywhere]">{context.label}</p> : null}
        {context.notes ? <p className="max-w-prose text-base text-ink [overflow-wrap:anywhere]">{context.notes}</p> : null}
        {phase || context.runKm !== null || context.coreLevel !== null ? (
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]">
            {phase ? <Fact label={t("phase")} value={`${phase.name}, ${t("weekRange", { first: phase.first, last: phase.last })}`} /> : null}
            {context.runKm !== null ? <Fact label={t("runKm")} value={t("km", { km: context.runKm })} /> : null}
            {context.coreLevel !== null ? <Fact label={t("coreLevel")} value={t("coreOf", { level: context.coreLevel })} /> : null}
          </dl>
        ) : null}
      </Card>
    </Section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-sm text-gray">{label}</dt>
      <dd className="text-base font-semibold text-ink [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}
