import { bodyWeightRowSchema, compareMaxesNewestFirst, currentMaxes, dayInTimeZone, daysBetween, displayWeight, formatWeight, isValidTimeZone, profileRowSchema, type HistorySet, type WeightUnit } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { LoadsSection } from "@/components/progress/loads-section";
import { MaxMonthsSection } from "@/components/progress/max-months-section";
import { MaxesSection } from "@/components/progress/maxes-section";
import { SleepSection } from "@/components/progress/sleep-section";
import { SummaryCards } from "@/components/progress/summary-cards";
import type { ExerciseRow, Loaded, LoadsModel, MaxItem, MaxMonthsModel, SleepMetricModel, SleepModel, SummaryModel, WeeksModel, WeightModel } from "@/components/progress/types";
import { WeeksSection } from "@/components/progress/weeks-section";
import { WeightSection } from "@/components/progress/weight-section";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { Link, redirect } from "@/i18n/navigation";
import { traceBlock } from "@/lib/block-trace";
import { CHECK_IN_WINDOW_DAYS, checkInDayRowSchema, checkInWindowStart, countCheckInDays, isPlausibleWeightKg, weightTrend, weightTrendRowSchema, weightTrendStart } from "@/lib/dashboard-data";
import { formatDayMonth, formatMonth, formatMonthKey, formatMonthYear, formatShortDay } from "@/lib/format";
import { HISTORY_COLUMNS, HISTORY_LIMIT, historyRowSchema, toHistorySet } from "@/lib/history-data";
import { MAX_COLUMNS, MAX_WINDOW, correctionRows, maxRowSchema, maxWeightText, mergeMaxRows } from "@/lib/maxes-data";
import { MAX_HISTORY_CARDS, maxHistoryStart, maxesByExercise } from "@/lib/max-months";
import { EFFORT_MIN_RANGE, SLEEP_COLUMNS, SLEEP_MIN_RANGE, SLEEP_PERIOD_LIMIT, sleepRowSchema, sleepSeries } from "@/lib/sleep-data";
import {
  DEFAULT_WEIGHT_PERIOD,
  LOAD_CARDS,
  LOAD_MIN_RANGE,
  VALUE_MIN_RANGE,
  WEIGHT_MIN_RANGE,
  WEIGHT_PERIOD_LIMIT,
  axisDays,
  exerciseLoad,
  finishedThisMonth,
  lineGeometry,
  parseWeightPeriod,
  progressHref,
  weeksScale,
  weeksStart,
  workoutsPerWeek,
} from "@/lib/progress-data";
import { requireConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";
import { exerciseName, exerciseRowSchema, parseRows } from "@/lib/workout-data";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ period?: string | string[]; sleep?: string | string[] }>;
};

/** How many maxes the page lists, the maxes screen has all of them */
const MAXES_SHOWN = 3;

/** Size of the large weight chart and of the small ones, in SVG units. Only the proportions of the points matter */
const WEIGHT_BOX = { width: 1000, height: 300 } as const;
const LOAD_BOX = { width: 300, height: 64 } as const;
const SLEEP_BOX = { width: 300, height: 80 } as const;

/** Rows read for the latest weight: a few, so a newest row that is refused (a number out of range) does not hide the older valid ones */
const LATEST_WEIGHT_ROWS = 5;

const finishedLogSchema = z.object({ id: z.uuid(), performed_on: z.string() });

/**
 * Progress as a dashboard (issue 134, proposal E): a row of four summary cards, the weight with its period, the workouts per
 * week, the maxes and a small chart of the load of each exercise trained recently. Every query names the own person
 * explicitly: a coach with consent can read the workouts of a client through row level security, and those are not the
 * personal history. Every block fails on its own, with an error state in its place and a trace of the block and the error code
 * only (lib/block-trace.ts). The person who hides their weight (ADR 0017) never has the weights read, and a profile that
 * cannot be read fails closed: no weight, and no load or max either, because their unit is unknown (never a fallback to kilograms).
 */
export default async function ProgressPage({ params, searchParams }: Props) {
  const { locale } = await params;
  // Validated against a whitelist, anything else is the default and is never used in a query
  const query = await searchParams;
  const period = parseWeightPeriod(query.period);
  const sleepPeriod = parseWeightPeriod(query.sleep);

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);
  const userId = auth.user.id;

  // The preferences first: the choice to hide the weight decides whether the weights are read at all (ADR 0017).
  // Fails closed: a profile that cannot be read as a profile never shows the weight
  const profileResult = await supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone, hide_weight").eq("id", userId).maybeSingle();
  const profile = profileResult.error ? null : profileRowSchema.safeParse(profileResult.data);
  const unit: WeightUnit | null = profile?.success ? profile.data.weight_unit : null;
  const hideWeight = !profile?.success || profile.data.hide_weight;
  const zone = profile?.success && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC";
  const today = dayInTimeZone(zone);
  const periodStart = weightTrendStart(today, period.days);
  const none = Promise.resolve({ data: [], error: null });
  const dayKnown = profile?.success === true;
  // With the weight hidden its period means nothing, so no link carries it
  const choice = { period: hideWeight ? DEFAULT_WEIGHT_PERIOD.key : period.key, sleep: sleepPeriod.key };
  const retryHref = progressHref(choice, "weight");

  const [setsResult, exercisesResult, weightResult, trendResult, maxesResult, correctionsResult, workoutsResult, checkInsResult, sleepResult] = await Promise.all([
    // Without the unit no load is shown, so the sets are not read either
    unit === null
      ? none
      : supabase.from("set_logs").select(HISTORY_COLUMNS).eq("workout_logs.user_id", userId).eq("completed", true).order("workout_logs(performed_on)", { ascending: false }).order("created_at", { ascending: false }).limit(HISTORY_LIMIT),
    supabase.from("exercises").select("id, slug, category, default_bar_id, exercise_translations(locale, name)").order("slug").limit(1000),
    // The weights are not asked for when the person hides them: the latest one, and the rows of the chosen period (newest first,
    // so a limit never cuts the latest ones)
    hideWeight
      ? none
      : supabase.from("body_metrics").select("id, measured_on, weight_kg").eq("user_id", userId).not("weight_kg", "is", null).lte("measured_on", today).order("measured_on", { ascending: false }).order("id", { ascending: false }).limit(LATEST_WEIGHT_ROWS),
    hideWeight
      ? none
      : supabase
          .from("body_metrics")
          .select("id, measured_on, weight_kg")
          .eq("user_id", userId)
          .not("weight_kg", "is", null)
          .gte("measured_on", periodStart)
          .lte("measured_on", today)
          .order("measured_on", { ascending: false })
          .order("id", { ascending: false })
          .limit(WEIGHT_PERIOD_LIMIT),
    supabase.from("one_rep_maxes").select(MAX_COLUMNS).eq("user_id", userId).order("measured_on", { ascending: false }).order("created_at", { ascending: false }).limit(MAX_WINDOW),
    correctionRows(supabase, userId),
    // Finished workouts of the eight weeks of the bar chart, which also hold the month of today
    // Without the profile the day of the person is unknown (the time zone would fall back to UTC), so no count by day is read
    !dayKnown ? none : supabase.from("workout_logs").select("id, performed_on").eq("user_id", userId).not("ended_at", "is", null).gte("performed_on", weeksStart(today)).lte("performed_on", today).order("performed_on", { ascending: false }).limit(1000),
    !dayKnown ? none : supabase.from("daily_check_ins").select("checked_on").eq("user_id", userId).gte("checked_on", checkInWindowStart(today)).lte("checked_on", today).limit(CHECK_IN_WINDOW_DAYS * 2),
    // Sleep and effort of the check-in: only the own rows (the table has no coach scope), and not read without the day of the person
    !dayKnown
      ? none
      : supabase
          .from("daily_check_ins")
          .select(SLEEP_COLUMNS)
          .eq("user_id", userId)
          .gte("checked_on", weightTrendStart(today, sleepPeriod.days))
          .lte("checked_on", today)
          .order("checked_on", { ascending: false })
          .limit(SLEEP_PERIOD_LIMIT),
  ]);

  const t = await getTranslations("Progress");
  const tl = await getTranslations("Progress.loads");
  const tw = await getTranslations("Progress.weeks");
  const tmm = await getTranslations("Progress.maxMonths");
  const ts = await getTranslations("Progress.sleep");
  const tx = await getTranslations("Maxes");
  const list = new Intl.ListFormat(locale, { style: "long", type: "conjunction" });

  // The trace keeps only the block and the error code, see lib/block-trace.ts
  for (const [block, error] of [
    ["profile", profileResult.error],
    ["weight", weightResult.error ?? trendResult.error],
    ["maxes", maxesResult.error ?? correctionsResult.error],
    ["loads", setsResult.error ?? exercisesResult.error],
    ["workouts", workoutsResult.error],
    ["check-ins", checkInsResult.error],
    ["sleep", sleepResult.error],
  ] as const) {
    if (error) traceBlock(block, error);
  }

  /** A block that cannot be built, because a row does not fit its schema, fails alone and is traced with no detail */
  function guard<T>(block: string, build: () => Loaded<T>): Loaded<T> {
    try {
      return build();
    } catch (error) {
      traceBlock(block, error);
      return { ok: false };
    }
  }

  // The latest weight, only when it is a number the database would accept
  const latestWeight = () => parseRows(bodyWeightRowSchema, weightResult.data).find((row) => isPlausibleWeightKg(row.weight_kg));

  // The weight: a value and its date, and the neutral chart of the period. No change, no goal, no colour. Not built at all when hidden
  function buildWeight(unitOfWeight: WeightUnit): Loaded<WeightModel | null> {
    if (weightResult.error || trendResult.error) return { ok: false };
    return guard("weight", () => {
      const last = latestWeight();
      if (!last) return { ok: true, value: null };
      const rows = parseRows(weightTrendRowSchema, trendResult.data);
      const points = weightTrend(rows, today, unitOfWeight, period.days);
      const values = points.map((point) => point.value);
      // When the read hit its limit the oldest rows of the period are not here: the chart starts at the oldest day that was read,
      // never at a day it knows nothing about
      const truncated = rows.length >= WEIGHT_PERIOD_LIMIT;
      const chartFrom = truncated ? (rows.map((row) => row.measured_on).filter((day) => day >= periodStart).sort()[0] ?? periodStart) : periodStart;
      const geometry = lineGeometry(points, { box: WEIGHT_BOX, minRange: WEIGHT_MIN_RANGE[unitOfWeight], axis: true, from: chartFrom, to: today });
      const axisDay = period.days > 180 ? formatMonthYear : formatDayMonth;
      const ago = daysBetween(last.measured_on, today);
      return {
        ok: true,
        value: {
          value: formatWeight(displayWeight(last.weight_kg, unitOfWeight), unitOfWeight),
          day: formatShortDay(last.measured_on, locale),
          ago: ago >= 0 ? ago : null,
          period: period.key,
          sleepPeriod: sleepPeriod.key,
          count: points.length,
          truncated,
          unit: unitOfWeight,
          minRange: formatWeight(WEIGHT_MIN_RANGE[unitOfWeight], unitOfWeight),
          chart: geometry
            ? {
                geometry,
                box: WEIGHT_BOX,
                yLabels: geometry.ticks.map((tick) => String(tick.value)).reverse(),
                xLabels: axisDays(chartFrom, today, 4).map((day) => axisDay(day, locale)),
                longDates: period.days > 180,
                low: formatWeight(Math.min(...values), unitOfWeight),
                high: formatWeight(Math.max(...values), unitOfWeight),
                // The same points that are drawn, newest first
                rows: [...points].reverse().map((point) => ({ day: formatShortDay(point.day, locale), text: formatWeight(point.value, unitOfWeight) })),
              }
            : null,
        },
      };
    });
  }

  // The maxes: the latest of up to three exercises, in the unit of the person
  const exercises = exercisesResult.error ? [] : safeRows("loads", () => parseRows(exerciseRowSchema, exercisesResult.data));
  function safeRows<T>(block: string, read: () => T[]): T[] {
    try {
      return read();
    } catch (error) {
      traceBlock(block, error);
      return [];
    }
  }

  function buildMaxes(): Loaded<MaxItem[]> {
    // Without the profile the unit is not known, so the block says it failed instead of showing a wrong unit
    if (maxesResult.error || correctionsResult.error || !unit || exercisesResult.error) return { ok: false };
    return guard("maxes", () => {
      const newest = [...currentMaxes(mergeMaxRows(parseRows(maxRowSchema, maxesResult.data), parseRows(maxRowSchema, correctionsResult.data))).values()].sort(compareMaxesNewestFirst).slice(0, MAXES_SHOWN);
      return {
        ok: true,
        value: newest.map((max) => {
          const exercise = exercises.find((row) => row.id === max.exercise_id);
          return { id: max.id, name: exercise ? exerciseName(exercise, locale) : "", weight: maxWeightText(max, unit), day: formatShortDay(max.measured_on, locale) };
        }),
      };
    });
  }

  // The performed sets of the exercises, newest day of the workout first as they were read
  type Built = { sets: Map<string, HistorySet[]>; order: { id: string; name: string; sets: number; lastDay: string }[]; newest: string | null };
  function buildHistory(): Loaded<Built> {
    if (!unit || setsResult.error || exercisesResult.error) return { ok: false };
    return guard("loads", () => {
      const rows = parseRows(historyRowSchema, setsResult.data);
      const sets = new Map<string, HistorySet[]>();
      const summary = new Map<string, { sets: number; lastDay: string }>();
      for (const row of rows) {
        sets.set(row.exercise_id, [...(sets.get(row.exercise_id) ?? []), toHistorySet(row)]);
        const held = summary.get(row.exercise_id);
        const day = row.workout_logs.performed_on;
        summary.set(row.exercise_id, { sets: (held?.sets ?? 0) + 1, lastDay: held && held.lastDay > day ? held.lastDay : day });
      }
      const order = exercises
        .flatMap((exercise) => {
          const found = summary.get(exercise.id);
          return found ? [{ id: exercise.id, name: exerciseName(exercise, locale), ...found }] : [];
        })
        .sort((a, b) => (a.lastDay < b.lastDay ? 1 : a.lastDay > b.lastDay ? -1 : a.name.localeCompare(b.name, locale)));
      // The sets come newest first, so the first one is the last exercise trained
      return { ok: true, value: { sets, order, newest: rows[0]?.exercise_id ?? null } };
    });
  }
  const history = buildHistory();

  const valueText = (load: NonNullable<ReturnType<typeof exerciseLoad>>, value: number, unitOfLoad: WeightUnit) =>
    load.metric === "load" ? formatWeight(value, unitOfLoad) : t(`measureValue.${load.measure}`, { value });

  // The small charts: the heaviest set of the last sessions of each exercise trained most recently, each with its own scale
  function buildLoads(): Loaded<LoadsModel> {
    if (!history.ok || !unit) return { ok: false };
    const { sets, order } = history.value;
    return guard("loads", () => {
      const items: LoadsModel["items"] = [];
      for (const entry of order) {
        if (items.length >= LOAD_CARDS) break;
        const load = exerciseLoad(sets.get(entry.id) ?? [], unit);
        const last = load?.points.at(-1);
        if (!load || !last) continue;
        const texts = load.points.map((point) => (load.metric === "load" ? String(point.value) : valueText(load, point.value, unit)));
        const written = list.format(texts);
        items.push({
          id: entry.id,
          name: entry.name,
          value: valueText(load, last.value, unit),
          day: formatShortDay(last.day, locale),
          geometry: lineGeometry(load.points, { box: LOAD_BOX, minRange: load.metric === "load" ? LOAD_MIN_RANGE[unit] : VALUE_MIN_RANGE, axis: false }),
          box: LOAD_BOX,
          summary: tl("lastSessions", { count: load.points.length, list: load.metric === "load" ? `${written} ${unit}` : written }),
        });
      }
      const all: ExerciseRow[] = order.map((entry) => ({ id: entry.id, name: entry.name, sets: entry.sets, day: formatShortDay(entry.lastDay, locale) }));
      return { ok: true, value: { items, all, truncated: Array.isArray(setsResult.data) && setsResult.data.length >= HISTORY_LIMIT } };
    });
  }

  const finishedDays = () => parseRows(finishedLogSchema, workoutsResult.data).map((row) => row.performed_on);

  function buildWeeks(): Loaded<WeeksModel | null> {
    if (workoutsResult.error) return { ok: false };
    return guard("workouts", () => {
      const weeks = workoutsPerWeek(finishedDays(), today);
      if (weeks.every((week) => week.count === 0)) return { ok: true, value: null };
      const scale = weeksScale(weeks);
      const counts = list.format(weeks.map((week) => String(week.count)));
      return {
        ok: true,
        value: { weeks: weeks.map((week) => ({ label: formatDayMonth(week.start, locale), count: week.count, current: week.current })), scale, summary: tw("summary", { list: counts, scale }) },
      };
    });
  }

  // The maxes by month: the current max of each exercise with its date and type, and the last 12 months written out. Replaced entries never show
  function buildMaxMonths(): Loaded<MaxMonthsModel> {
    if (maxesResult.error || correctionsResult.error || !unit || exercisesResult.error) return { ok: false };
    return guard("maxes", () => {
      const rows = mergeMaxRows(parseRows(maxRowSchema, maxesResult.data), parseRows(maxRowSchema, correctionsResult.data));
      const start = maxHistoryStart(today);
      const found = maxesByExercise(rows, today);
      const items = found
        .slice(0, MAX_HISTORY_CARDS)
        .map((entry) => {
          const exercise = exercises.find((row) => row.id === entry.exerciseId);
          const name = exercise ? exerciseName(exercise, locale) : tx("unknownExercise");
          const kind = (source: string) => tx(`sources.${source}`);
          const points = entry.months.map(({ row }) => ({ day: row.measured_on, value: displayWeight(row.value_kg, unit, row.entered_value !== null && row.entered_unit !== null ? { value: row.entered_value, unit: row.entered_unit } : undefined) }));
          const geometry = lineGeometry(points, { box: LOAD_BOX, minRange: LOAD_MIN_RANGE[unit], axis: false, from: start, to: today });
          const values = points.map((point) => point.value);
          const written = list.format(entry.months.map(({ month, row }) => tmm("monthItem", { month: formatMonthKey(month, locale), value: maxWeightText(row, unit), type: kind(row.source) })));
          return {
            id: entry.exerciseId,
            name,
            value: maxWeightText(entry.current, unit),
            meta: tmm("currentMeta", { type: kind(entry.current.source), day: formatShortDay(entry.current.measured_on, locale) }),
            geometry,
            box: LOAD_BOX,
            chartLabel: geometry ? tmm("chartLabel", { name, count: points.length, low: formatWeight(Math.min(...values), unit), high: formatWeight(Math.max(...values), unit) }) : "",
            summary: entry.months.length === 0 ? tmm("noMonths") : `${tmm("months", { count: entry.months.length, list: written })}${entry.months.length === 1 ? ` ${tmm("oneMonth")}` : ""}`,
          };
        });
      return { ok: true, value: { items, more: found.length > items.length, shown: items.length, truncated: Array.isArray(maxesResult.data) && maxesResult.data.length >= MAX_WINDOW, limit: MAX_WINDOW } };
    });
  }

  // Sleep and effort from the check-in, as the person wrote them. Fewer than two days in the period: not drawn at all
  function buildSleep(): Loaded<SleepModel> {
    if (sleepResult.error) return { ok: false };
    return guard("sleep", () => {
      const series = sleepSeries(parseRows(sleepRowSchema, sleepResult.data), today, sleepPeriod.days);
      const periodName = ts(`periodName.${sleepPeriod.key}`);
      const from = weightTrendStart(today, sleepPeriod.days);
      const hoursText = (value: number) => ts("hoursValue", { value });
      const effortText = (value: number) => ts("effortValue", { value });
      const metric = (kind: "hours" | "effort", points: typeof series.hours): SleepMetricModel | null => {
        const last = points.at(-1);
        const minRange = kind === "hours" ? SLEEP_MIN_RANGE : EFFORT_MIN_RANGE;
        const geometry = lineGeometry(points, { box: SLEEP_BOX, minRange, axis: false, from, to: today });
        if (!last || !geometry) return null;
        const text = kind === "hours" ? hoursText : effortText;
        const values = points.map((point) => point.value);
        const facts = { period: periodName, count: points.length, low: text(Math.min(...values)), high: text(Math.max(...values)) };
        return {
          value: text(last.value),
          day: formatShortDay(last.day, locale),
          geometry,
          box: SLEEP_BOX,
          chartLabel: ts(kind === "hours" ? "chartLabelHours" : "chartLabelEffort", facts),
          range: ts("range", { ...facts, minRange: ts(`minRange.${kind}`) }),
        };
      };
      const ready = series.entries.length >= 2;
      const hours = ready ? metric("hours", series.hours) : null;
      const effort = ready ? metric("effort", series.effort) : null;
      const missing = ready ? (["hours", "effort"] as const).filter((kind) => (kind === "hours" ? hours : effort) === null).map((kind) => ts("notEnough", { metric: ts(`metricName.${kind}`), period: periodName })) : [];
      const cell = (value: number | null, text: (value: number) => string) => (value === null ? ts("notLogged") : text(value));
      return {
        ok: true,
        value: {
          period: sleepPeriod.key,
          ready,
          hours,
          effort,
          missing,
          // A short date (no year) fits a 320 px table, the year is added only for a day of another year
          rows: ready ? series.entries.map((entry) => ({ day: entry.day.slice(0, 4) === today.slice(0, 4) ? formatDayMonth(entry.day, locale) : formatShortDay(entry.day, locale), hours: cell(entry.hours, hoursText), quality: cell(entry.quality, (value) => ts("qualityValue", { value })), effort: cell(entry.effort, effortText) })) : [],
        },
      };
    });
  }

  function buildSummary(): SummaryModel {
    const load = (): SummaryModel["load"] => {
      if (!history.ok || !unit) return undefined;
      return guard("loads", () => {
        const newest = history.value.newest;
        const entry = history.value.order.find((row) => row.id === newest);
        const found = newest ? exerciseLoad(history.value.sets.get(newest) ?? [], unit) : null;
        const last = found?.points.at(-1);
        if (!entry || !found || !last) return { ok: true, value: null };
        return { ok: true, value: { value: valueText(found, last.value, unit), name: entry.name, day: formatShortDay(last.day, locale) } };
      });
    };
    return {
      // Undefined when hidden: the card is not drawn and the weight was never read
      weight:
        hideWeight || !unit
          ? undefined
          : weightResult.error
            ? { ok: false }
            : guard("weight", () => {
                const last = latestWeight();
                return { ok: true, value: last ? { value: formatWeight(displayWeight(last.weight_kg, unit), unit), day: formatShortDay(last.measured_on, locale) } : null };
              }),
      // Counts by day need the day of the person: without the profile the time zone would be a guess, so they are not shown
      workouts: !dayKnown
        ? undefined
        : workoutsResult.error
          ? { ok: false }
          : guard("workouts", () => ({ ok: true, value: { count: finishedThisMonth(finishedDays(), today), month: formatMonth(today, locale) } })),
      checkIns: !dayKnown
        ? undefined
        : checkInsResult.error
          ? { ok: false }
          : guard("check-ins", () => ({ ok: true, value: { count: countCheckInDays(parseRows(checkInDayRowSchema, checkInsResult.data), today), total: CHECK_IN_WINDOW_DAYS } })),
      // A failed read of the history is also a failed card
      load: !unit ? undefined : history.ok ? load() : { ok: false },
    };
  }

  const summary = buildSummary();

  return (
    <Page>
      <PageHeader title={t("title")} intro={t("pageIntro")} />
      <SummaryCards model={summary} retryHref={retryHref} />
      {hideWeight || !unit ? (
        // Hidden by a profile that cannot be read (fails closed), not by choice: say so, never with a value
        !profile?.success ? <p className="text-sm text-gray">{t("weightUnavailable")}</p> : null
      ) : (
        <WeightSection model={buildWeight(unit)} retryHref={retryHref} />
      )}
      <div className="grid gap-7 sm:gap-8 lg:gap-10 xl:grid-cols-12 xl:gap-x-6 xl:gap-y-10">
        {/* The weeks are days of the person: without the profile they are not drawn */}
        {dayKnown ? (
          <div className="flex min-w-0 flex-col xl:col-span-7">
            <WeeksSection model={buildWeeks()} retryHref={retryHref} />
          </div>
        ) : null}
        <div className={`flex min-w-0 flex-col ${dayKnown ? "xl:col-span-5" : "xl:col-span-12"}`}>
          <MaxesSection model={buildMaxes()} retryHref={retryHref} />
        </div>
      </div>
      <MaxMonthsSection model={buildMaxMonths()} retryHref={retryHref} />
      <LoadsSection model={buildLoads()} retryHref={retryHref} />
      {/* Sleep and effort are days of the person: without the profile they are not drawn and not read */}
      {dayKnown ? <SleepSection model={buildSleep()} choice={choice} retryHref={retryHref} /> : null}

      <Link href="/app" className="inline-flex min-h-11 min-w-11 items-center self-start text-sm underline">
        {t("back")}
      </Link>
    </Page>
  );
}
