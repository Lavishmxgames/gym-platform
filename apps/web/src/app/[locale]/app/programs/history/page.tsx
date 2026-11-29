import { HISTORY, dayInTimeZone, isBackdatedLog, isValidTimeZone, monthOfDay, monthRange, monthsBetween, parseHistoryQuery, type HistoryQuery } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { HistoryResults, FilterBar, OpenWorkoutRow } from "@/components/history/history-view";
import type { HistoryFilters, HistoryList, HistoryModel, HistoryRow, Loaded, OpenRow } from "@/components/history/types";
import { RoutinesNav } from "@/components/programs/routines-nav";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { redirect } from "@/i18n/navigation";
import { traceBlock } from "@/lib/block-trace";
import { formatDay, formatTime } from "@/lib/format";
import { requireConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";
import {
  LOG_COLUMNS,
  LOG_COLUMNS_BY_ROUTINE,
  OPEN_COLUMNS,
  durationMinutes,
  groupByMonth,
  historyLogSchema,
  openLogSchema,
  pageCount,
  pageWindow,
  prescriptionCountSchema,
  routineOptionSchema,
  setCountSchema,
  splitWindow,
  summarizeSeries,
  type HistoryLog,
  type PrescriptionCountRow,
  type SetCountRow,
} from "@/lib/workout-history";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Most rows read to count the sets of one page. A read that reaches it may be cut by the API, so the counts are not shown rather than shown wrong */
const COUNT_LIMIT = 1000;
// The guard on COUNT_LIMIT depends on the default max_rows of PostgREST and Supabase (1000): a lower setting would cut sooner than the guard sees

/**
 * Routines, History: the finished workouts of the person, newest first, grouped by month. Read only. Every query names the own person
 * (`user_id`) on top of row level security, which also lets a coach with consent read a client: those workouts are never listed here.
 * The address is read with whitelists (`parseHistoryQuery`): a month has to be one the person has workouts in, a routine one of their own
 * routines, a page a small integer, and anything else falls back. Each block fails on its own with an icon, words and a retry link, and is
 * traced on the server with its name and the error code only (`lib/block-trace.ts`): the quiet row of the open workout, the filters, the
 * list, and the sets of the page. A list that fails is never an empty list.
 */
export default async function HistoryPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const raw = await searchParams;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);
  const userId = auth.user.id;
  const t = await getTranslations("History");

  const finished = () => supabase.from("workout_logs").select("performed_on").eq("user_id", userId).not("ended_at", "is", null);
  const [profileResult, openResult, oldestResult, newestResult, routinesResult] = await Promise.all([
    supabase.from("profiles").select("timezone").eq("id", userId).maybeSingle(),
    supabase.from("workout_logs").select(OPEN_COLUMNS).eq("user_id", userId).is("ended_at", null).order("started_at", { ascending: false }).limit(1),
    finished().order("performed_on", { ascending: true }).limit(1),
    finished().order("performed_on", { ascending: false }).limit(1),
    supabase.from("programs").select("id, name").eq("user_id", userId).order("name").limit(HISTORY.routinesMax),
  ]);

  // The time zone only draws the hour of the open workout. Without a readable profile the hour is left out, the list uses calendar days
  const profile = profileResult.error ? null : z.object({ timezone: z.string() }).safeParse(profileResult.data);
  if (profileResult.error) traceBlock("history-profile", profileResult.error);
  const zone = profile?.success && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : null;

  // Filters block: the months between the first and the last finished workout, and the routines of the person
  const days = z.array(z.object({ performed_on: z.string() }));
  const oldest = oldestResult.error ? null : days.safeParse(oldestResult.data ?? []);
  const newest = newestResult.error ? null : days.safeParse(newestResult.data ?? []);
  const routines = routinesResult.error ? null : z.array(routineOptionSchema).safeParse(routinesResult.data ?? []);
  for (const failed of [oldestResult, newestResult, routinesResult]) if (failed.error) traceBlock("history-filters", failed.error);
  const filtersOk = oldest?.success === true && newest?.success === true && routines?.success === true;
  if (!filtersOk && !oldestResult.error && !newestResult.error && !routinesResult.error) traceBlock("history-filters", { code: "invalid_shape" });
  const first = oldest?.success ? monthOfDay(oldest.data[0]?.performed_on ?? "") : null;
  const last = newest?.success ? monthOfDay(newest.data[0]?.performed_on ?? "") : null;
  const months = filtersOk ? (first && last ? monthsBetween(first, last) : []) : null;
  const routineOptions = routines?.success ? routines.data : null;

  const query: HistoryQuery = parseHistoryQuery(raw, { routineIds: routineOptions?.map((routine) => routine.id) ?? null, months });
  const filters: Loaded<HistoryFilters> = filtersOk && months && routineOptions ? { ok: true, value: { months, routines: routineOptions } } : { ok: false };

  // Block: the workout in progress
  let open: Loaded<OpenRow | null>;
  const openParsed = openResult.error ? null : z.array(openLogSchema).safeParse(openResult.data ?? []);
  if (openResult.error) traceBlock("history-open", openResult.error);
  else if (openParsed && !openParsed.success) traceBlock("history-open", { code: "invalid_shape" });
  if (openParsed?.success) {
    const log = openParsed.data[0];
    const today = zone ? log?.performed_on === dayInTimeZone(zone) : false;
    open = {
      ok: true,
      value: log
        ? {
            id: log.id,
            title: log.workouts?.title ?? null,
            day: formatDay(log.performed_on, locale),
            time: zone && log.started_at ? formatTime(log.started_at, locale, zone) : null,
            today,
            backdated: zone !== null && isBackdatedLog(log.performed_on, log.started_at, zone),
            sets: log.set_logs[0]?.count ?? 0,
          }
        : null,
    };
  } else open = { ok: false };

  // Blocks: the list, and the sets of its page. One query counts the finished workouts (the pagination) and reads the rows of the page
  // and one more row on each side, to tell that a month goes on in the next page
  async function readPage(page: number) {
    let select = supabase.from("workout_logs").select(query.routine ? LOG_COLUMNS_BY_ROUTINE : LOG_COLUMNS, { count: "exact" }).eq("user_id", userId).not("ended_at", "is", null);
    const range = query.month ? monthRange(query.month) : null;
    if (range) select = select.gte("performed_on", range.from).lt("performed_on", range.to);
    if (query.routine) select = select.eq("workouts.program_weeks.program_id", query.routine);
    const window = pageWindow(page);
    return select.order("performed_on", { ascending: false }).order("ended_at", { ascending: false }).order("id", { ascending: false }).range(window.from, window.to);
  }

  let page = query.page;
  let pageResult = await readPage(page);
  // The API refuses a range that starts past the last row (PGRST103): an address with a page that is too high falls back to the first one
  if (pageResult.error?.code === "PGRST103" && page > 1) {
    page = 1;
    pageResult = await readPage(page);
  }
  const total = pageResult.count ?? 0;
  // A page that starts right at the end shows the last one
  if (!pageResult.error && (pageResult.data?.length ?? 0) <= (page > 1 ? 1 : 0) && total > 0 && page > pageCount(total)) {
    page = pageCount(total);
    pageResult = await readPage(page);
  }
  const rowsParsed = pageResult.error ? null : z.array(historyLogSchema).safeParse(pageResult.data ?? []);
  if (pageResult.error) traceBlock("history-list", pageResult.error);
  else if (rowsParsed && !rowsParsed.success) traceBlock("history-list", { code: "invalid_shape" });

  let list: Loaded<HistoryList> = { ok: false };
  let seriesOk = true;
  if (rowsParsed?.success) {
    const split = splitWindow<HistoryLog>(rowsParsed.data, page);
    const ids = split.items.map((log) => log.id);
    let sets: SetCountRow[] = [];
    let prescriptions: PrescriptionCountRow[] = [];
    if (ids.length > 0) {
      const [setsResult, prescriptionsResult] = await Promise.all([
        supabase.from("set_logs").select("workout_log_id, planned_line_id").in("workout_log_id", ids).limit(COUNT_LIMIT),
        supabase.from("workout_log_prescriptions").select("workout_log_id, workout_exercise_id, sets").in("workout_log_id", ids).limit(COUNT_LIMIT),
      ]);
      const setsParsed = setsResult.error ? null : z.array(setCountSchema).safeParse(setsResult.data ?? []);
      const prescriptionsParsed = prescriptionsResult.error ? null : z.array(prescriptionCountSchema).safeParse(prescriptionsResult.data ?? []);
      if (setsResult.error) traceBlock("history-series", setsResult.error);
      if (prescriptionsResult.error) traceBlock("history-series", prescriptionsResult.error);
      const complete = setsParsed?.success && prescriptionsParsed?.success && setsParsed.data.length < COUNT_LIMIT && prescriptionsParsed.data.length < COUNT_LIMIT;
      if (complete && setsParsed && prescriptionsParsed) {
        sets = setsParsed.data;
        prescriptions = prescriptionsParsed.data;
      } else {
        seriesOk = false;
        if (!setsResult.error && !prescriptionsResult.error) traceBlock("history-series", { code: "invalid_or_cut" });
      }
    }
    const rows = split.items.map((log): HistoryRow => {
      const week = log.workouts?.program_weeks ?? null;
      return {
        id: log.id,
        performed_on: log.performed_on,
        title: log.workouts?.title ?? null,
        // No workout and a saved copy: the routine was deleted or replaced. Without the copy read it cannot be told, and it is not guessed
        removed: seriesOk && log.workout_id === null && prescriptions.some((line) => line.workout_log_id === log.id),
        routine: week?.programs?.name ?? null,
        week: week?.week_number ?? null,
        series: seriesOk
          ? summarizeSeries(
              sets.filter((set) => set.workout_log_id === log.id),
              prescriptions.filter((line) => line.workout_log_id === log.id),
            )
          : null,
        // A past session logged afterwards: the time between opening and finishing is not the duration of the workout
        minutes: zone !== null && isBackdatedLog(log.performed_on, log.started_at, zone) ? null : durationMinutes(log.started_at, log.ended_at),
      };
    });
    const offset = (page - 1) * HISTORY.pageSize;
    list = {
      ok: true,
      value: { total, page, pages: pageCount(total), first: rows.length > 0 ? offset + 1 : 0, last: offset + rows.length, groups: groupByMonth(rows, split.previous, split.next) },
    };
  }

  const model: HistoryModel = { query: { ...query, page }, open, filters, list, seriesOk };
  // With no finished workout at all there is nothing to filter, the filters are not drawn
  const empty = list.ok && list.value.total === 0 && query.month === null && query.routine === null;

  return (
    <Page>
      <PageHeader title={t("title")} intro={t("intro")} />
      <RoutinesNav current="history" />
      <OpenWorkoutRow open={open} />
      {empty ? null : <FilterBar filters={filters} query={model.query} />}
      <HistoryResults model={model} />
    </Page>
  );
}
