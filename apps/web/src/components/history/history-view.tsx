import type { HistoryQuery } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { BlockError } from "@/components/ui/block-error";
import { Button } from "@/components/ui/button";
import { CheckIcon, ChevronIcon } from "@/components/ui/icons";
import { StatusChip } from "@/components/ui/status-chip";
import { TextLink } from "@/components/ui/text-link";
import { Link } from "@/i18n/navigation";
import { capitalize, formatDay, formatMonthKey, formatMonthKeyName, formatWeekdayShort } from "@/lib/format";
import { historyHref, monthsByYear } from "@/lib/workout-history";
import type { HistoryFilters, HistoryList, HistoryRow, HistoryModel, Loaded, OpenRow } from "./types";

// The History screen (issue 152, proposal F). A read only list: no filled button, no score, no good or bad colour. Sets are plain words
// ("16 of 18 sets"), each row is one whole link to the finished workout. Native `details` hold the filters, so nothing needs script.

/** The quiet row of the workout in progress: a tint line with an outline Continue. It is not a row of the list, the workout is not finished */
export function OpenWorkoutRow({ open }: { open: Loaded<OpenRow | null> }) {
  const t = useTranslations("History.open");
  if (!open.ok) return <BlockError message={t("error")} retry={t("retry")} href="/app/programs/history" />;
  if (open.value === null) return null;
  const row = open.value;
  const when = row.backdated ? t("openedPast", { day: row.day }) : row.today ? (row.time ? t("openedToday", { time: row.time }) : t("openedTodayNoTime")) : t("openedEarlier", { day: row.day });
  return (
    <div className="flex flex-col gap-4 rounded-3xl bg-tint p-4 text-ink sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-row font-semibold [overflow-wrap:anywhere]">{row.title === null ? t("freeTitle", { when }) : t("title", { title: row.title, when })}</p>
          <StatusChip state="active" tone="tint">
            {t("chip")}
          </StatusChip>
        </div>
        <p className="text-sm text-ink">{t("text", { count: row.sets })}</p>
      </div>
      <Button href={`/app/log/${row.id}`} variant="secondary" className="sm:shrink-0">
        {t("continue")}
      </Button>
    </div>
  );
}

const summaryActive = "group flex min-h-13 cursor-pointer list-none items-center gap-3 rounded-[14px] border-[1.5px] px-4 py-2 text-base text-ink [&::-webkit-details-marker]:hidden border-royal bg-tint";
const summaryIdle = "group flex min-h-13 cursor-pointer list-none items-center gap-3 rounded-[14px] border-[1.5px] px-4 py-2 text-base text-ink [&::-webkit-details-marker]:hidden border-gray bg-surface";
const optionClass = "flex min-h-11 min-w-11 items-center justify-between gap-2 rounded-xl px-3 py-2 text-base text-ink no-underline hover:bg-tint";
const currentOptionClass = "flex min-h-11 min-w-11 items-center justify-between gap-2 rounded-xl bg-tint px-3 py-2 text-base font-semibold text-navy no-underline";

/** One filter: a native `details` whose summary names the filter and its value, and whose panel is a list of links. The active one carries a check and a royal border */
function FilterBox({ id, label, value, active, children }: { id: string; label: string; value: string; active: boolean; children: ReactNode }) {
  return (
    <details className="group min-w-0">
      <summary id={id} className={active ? summaryActive : summaryIdle}>
        {active ? <CheckIcon className="text-royal" /> : null}
        <span className="shrink-0 text-sm font-semibold uppercase tracking-[0.1em] text-gray">{label}</span>
        <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{value}</span>
        <ChevronIcon className="text-gray" />
      </summary>
      <div className="mt-2 rounded-3xl border border-gray/25 bg-surface p-2">{children}</div>
    </details>
  );
}

/** Month and Routine as native details with links. A link keeps the other filter and goes back to the first page */
export function FilterBar({ filters, query }: { filters: Loaded<HistoryFilters>; query: HistoryQuery }) {
  const t = useTranslations("History.filters");
  const locale = useLocale();
  if (!filters.ok) return <BlockError message={t("error")} retry={t("retry")} href={historyHref(query, { page: query.page })} />;
  const { months, routines } = filters.value;
  const routineName = routines.find((routine) => routine.id === query.routine)?.name ?? null;
  return (
    <div className="grid items-start gap-3 md:grid-cols-2">
      <FilterBox id="filter-month" label={t("month")} value={query.month ? capitalize(formatMonthKey(query.month, locale), locale) : t("allMonths")} active={query.month !== null}>
        <nav aria-label={t("monthLabel")} className="flex flex-col gap-1">
          <Link href={historyHref(query, { month: null })} aria-current={query.month === null ? "page" : undefined} className={query.month === null ? currentOptionClass : optionClass}>
            {t("allMonthsOption")}
            {query.month === null ? <CheckIcon /> : null}
          </Link>
          {monthsByYear(months).map((group) => (
            <div key={group.year} className="flex flex-col gap-1">
              <p className="px-3 pt-2 text-sm font-semibold text-gray">{group.year}</p>
              <ul className="grid grid-cols-2 gap-1 sm:grid-cols-3">
                {group.months.map((month) => (
                  <li key={month} className="flex">
                    <Link href={historyHref(query, { month })} aria-current={query.month === month ? "page" : undefined} className={`${query.month === month ? currentOptionClass : optionClass} w-full`}>
                      {capitalize(formatMonthKeyName(month, locale), locale)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </FilterBox>
      <FilterBox id="filter-routine" label={t("routine")} value={routineName ?? t("allRoutines")} active={query.routine !== null}>
        <nav aria-label={t("routineLabel")} className="flex flex-col gap-1">
          <Link href={historyHref(query, { routine: null })} aria-current={query.routine === null ? "page" : undefined} className={query.routine === null ? currentOptionClass : optionClass}>
            {t("allRoutinesOption")}
            {query.routine === null ? <CheckIcon /> : null}
          </Link>
          {routines.length === 0 ? <p className="px-3 py-2 text-sm text-gray">{t("noRoutines")}</p> : null}
          {routines.map((routine) => (
            <Link key={routine.id} href={historyHref(query, { routine: routine.id })} aria-current={query.routine === routine.id ? "page" : undefined} className={query.routine === routine.id ? currentOptionClass : optionClass}>
              <span className="min-w-0 [overflow-wrap:anywhere]">{routine.name}</span>
              {query.routine === routine.id ? <CheckIcon /> : null}
            </Link>
          ))}
        </nav>
      </FilterBox>
    </div>
  );
}

function seriesText(t: ReturnType<typeof useTranslations>, row: HistoryRow): string | null {
  const series = row.series;
  if (series === null) return null;
  if (series.kind === "of") return t("seriesOf", { done: series.done, total: series.total });
  if (series.kind === "count") return t("seriesCount", { count: series.count });
  return series.notes > 0 ? t("seriesNoneNotes", { notes: series.notes }) : t("seriesNone");
}

const columns = "grid-cols-[3.25rem_minmax(0,1fr)_1.25rem] sm:grid-cols-[4rem_minmax(0,1fr)_10rem_7.5rem_1.25rem]";

function Row({ row }: { row: HistoryRow }) {
  const t = useTranslations("History.row");
  const locale = useLocale();
  const series = seriesText(t, row);
  const sub = row.removed ? t("removedRoutine") : row.title === null || row.routine === null ? t("noRoutine") : row.week === null ? row.routine : t("routineWeek", { routine: row.routine, week: row.week });
  return (
    <li className="border-b border-gray/25">
      <Link href={`/app/log/${row.id}`} className={`grid min-h-18 items-center gap-x-4 gap-y-1 rounded-2xl px-2 py-3 text-ink no-underline hover:bg-tint ${columns}`}>
        <span aria-hidden="true" className="col-start-1 row-span-2 flex flex-col items-center sm:row-span-1">
          <span className="text-sm font-semibold uppercase tracking-[0.08em] text-gray">{formatWeekdayShort(row.performed_on, locale)}</span>
          <span className="font-display text-card font-bold tabular-nums">{Number(row.performed_on.slice(8, 10))}</span>
        </span>
        <span className="col-start-2 row-start-1 flex min-w-0 flex-col gap-0.5 sm:row-start-auto">
          <span className="sr-only">{capitalize(formatDay(row.performed_on, locale), locale)}. </span>
          <span className="text-row font-semibold [overflow-wrap:anywhere]">{row.title ?? (row.removed ? t("untitled") : t("freeTitle"))}</span>
          <span className="text-sm text-gray [overflow-wrap:anywhere]">{sub}</span>
        </span>
        <span className="col-start-2 row-start-2 flex flex-wrap items-center gap-x-4 gap-y-0.5 sm:contents">
          <span className="text-base text-ink sm:col-start-3">{series}</span>
          <span className="inline-flex items-center gap-1.5 text-sm text-gray sm:col-start-4">
            {row.minutes === null ? null : (
              <>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="shrink-0">
                  <path d="M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5v3.4l2 1.2" />
                </svg>
                {t("minutes", { minutes: row.minutes })}
              </>
            )}
          </span>
        </span>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="col-start-3 row-span-2 row-start-1 shrink-0 text-gray sm:col-start-5 sm:row-span-1">
          <path d="M7.5 4.5L13 10l-5.5 5.5" />
        </svg>
      </Link>
    </li>
  );
}

function MonthSection({ group, page }: { group: HistoryList["groups"][number]; page: number }) {
  const t = useTranslations("History.group");
  const locale = useLocale();
  const id = `month-${group.month}`;
  const meta =
    group.fromPrevious || group.toNext
      ? [t("onThisPage", { count: group.items.length }), group.fromPrevious ? t("fromPrevious", { page: page - 1 }) : null, group.toNext ? t("toNext", { page: page + 1 }) : null].filter(Boolean).join(", ")
      : t("count", { count: group.items.length });
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="text-section font-semibold tracking-tight text-ink">
          {capitalize(formatMonthKey(group.month, locale), locale)}
        </h2>
        <p className="text-sm text-gray">{meta}</p>
      </div>
      <div aria-hidden="true" className={`hidden gap-x-4 px-2 text-sm font-semibold uppercase tracking-[0.1em] text-gray sm:grid ${columns}`}>
        <span>{t("columnDate")}</span>
        <span>{t("columnWorkout")}</span>
        <span>{t("columnSeries")}</span>
        <span>{t("columnDuration")}</span>
        <span />
      </div>
      <ul className="flex flex-col border-t border-gray/25">
        {group.items.map((row) => (
          <Row key={row.id} row={row} />
        ))}
      </ul>
    </section>
  );
}

const pageLink = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border-2 border-royal px-5 font-semibold text-royal no-underline hover:bg-royal hover:text-surface";

function Pagination({ query, list }: { query: HistoryQuery; list: HistoryList }) {
  const t = useTranslations("History.pagination");
  if (list.pages <= 1) return null;
  return (
    <nav aria-label={t("label")} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      {list.page > 1 ? (
        <Link href={historyHref(query, { page: list.page - 1 })} rel="prev" className={pageLink}>
          {t("previous")}
        </Link>
      ) : (
        <span />
      )}
      <p className="order-last w-full text-center text-sm text-gray sm:order-none sm:w-auto">
        <span className="block text-base text-ink">{t("pageOf", { page: list.page, pages: list.pages })}</span>
        {t("range", { first: list.first, last: list.last, total: list.total })}
      </p>
      {list.page < list.pages ? (
        <Link href={historyHref(query, { page: list.page + 1 })} rel="next" className={pageLink}>
          {t("next")}
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

function ResultLine({ query, filters, total }: { query: HistoryQuery; filters: Loaded<HistoryFilters>; total: number }) {
  const t = useTranslations("History.results");
  const locale = useLocale();
  const filtered = query.month !== null || query.routine !== null;
  const routine = filters.ok ? (filters.value.routines.find((entry) => entry.id === query.routine)?.name ?? "") : "";
  const kind = !filtered ? "all" : query.month && routine ? "both" : query.month ? "month" : "routine";
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <p role="status" className="text-base text-gray">
        {t(kind, { count: total, routine, month: query.month ? formatMonthKey(query.month, locale) : "" })}
      </p>
      {filtered ? <TextLink href="/app/programs/history">{t("clear")}</TextLink> : null}
    </div>
  );
}

/** The list, or its error, empty or no results state. A failed read is an error with a retry, never an empty list */
export function HistoryResults({ model }: { model: HistoryModel }) {
  const t = useTranslations("History");
  const { list, query, filters } = model;
  if (!list.ok) return <BlockError message={t("error.message")} retry={t("error.retry")} href={historyHref(query, { page: query.page })} />;
  const value = list.value;
  const filtered = query.month !== null || query.routine !== null;
  if (value.total === 0 && !filtered) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-3xl border-2 border-dashed border-gray p-5 sm:p-6">
        <h2 className="text-card font-semibold text-ink">{t("empty.title")}</h2>
        <p className="max-w-prose text-base text-gray">{t("empty.text")}</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Button href="/app" variant="secondary">
            {t("empty.today")}
          </Button>
          <TextLink href="/app/programs">{t("empty.routines")}</TextLink>
        </div>
      </div>
    );
  }
  if (value.total === 0) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-3xl border-2 border-dashed border-gray p-5 sm:p-6">
        <h2 className="text-card font-semibold text-ink">{t("noResults.title")}</h2>
        <p className="max-w-prose text-base text-gray">{t("noResults.text")}</p>
        <TextLink href="/app/programs/history">{t("results.clear")}</TextLink>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <ResultLine query={query} filters={filters} total={value.total} />
      {model.seriesOk ? null : <BlockError message={t("seriesError.message")} retry={t("seriesError.retry")} href={historyHref(query, { page: value.page })} />}
      {value.groups.map((group) => (
        <MonthSection key={group.month} group={group} page={value.page} />
      ))}
      <Pagination query={query} list={value} />
    </div>
  );
}
