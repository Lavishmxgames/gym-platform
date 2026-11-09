import {
  bodyWeightRowSchema,
  buildHistory,
  chartSeries,
  compareMaxesNewestFirst,
  currentMaxes,
  dayInTimeZone,
  daysBetween,
  displayWeight,
  formatWeight,
  isValidTimeZone,
  profileRowSchema,
  weightReminderDue,
  type WeightUnit,
} from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { CheckInCard } from "@/components/dashboard/check-in-card";
import { KeyDataCard } from "@/components/dashboard/key-data-card";
import { MaxesCard } from "@/components/dashboard/maxes-card";
import { ProgressCard } from "@/components/dashboard/progress-card";
import { TodayCard } from "@/components/dashboard/today-card";
import type { CheckInModel, KeyDataModel, MaxItem, ProgressModel, TodayLine, TodayModel, TodayWorkout, WeekModel } from "@/components/dashboard/types";
import { WeekCard } from "@/components/dashboard/week-card";
import { redirect } from "@/i18n/navigation";
import {
  buildWeek,
  CHECK_IN_WINDOW_DAYS,
  checkInDayRowSchema,
  checkInWindowStart,
  countCheckInDays,
  currentProgramWeek,
  DASHBOARD_HISTORY_LIMIT,
  dashboardProgramSchema,
  FINISHED_LOG_COLUMNS,
  finishedLogRowSchema,
  lineState,
  pickProgram,
  PROGRAM_COLUMNS,
  setsOfLine,
  WEEK_LOG_COLUMNS,
  weekDays,
  weekdayOf,
  weekLogRowSchema,
  WEIGHT_SPARK_BOX,
  WEIGHT_TREND_LIMIT,
  weightSparkline,
  weightTrend,
  weightTrendRowSchema,
  weightTrendStart,
  type DashboardSet,
} from "@/lib/dashboard-data";
import { formatDay, formatShortDay, weekdayName } from "@/lib/format";
import { HISTORY_COLUMNS, historyRowSchema, toHistorySet } from "@/lib/history-data";
import { MAX_COLUMNS, MAX_WINDOW, correctionRows, maxRowSchema, maxWeightText, mergeMaxRows } from "@/lib/maxes-data";
import { prescriptionText } from "@/lib/prescription";
import { plannedWorkoutRowSchema, type LineRow, type PlannedWorkoutRow } from "@/lib/program-data";
import { createClient } from "@/lib/supabase/server";
import { exerciseName, exerciseRowSchema, parseRows } from "@/lib/workout-data";

type Props = { params: Promise<{ locale: string }> };

/** How many maxes the dashboard lists */
const MAXES_SHOWN = 3;
/** How many sessions the small chart draws */
const SESSIONS_SHOWN = 5;

const PLANNED_WEEK_COLUMNS =
  "id, week_number, workouts(id, weekday, title, kind, workout_sections(id, position, label, kind, duration_minutes, workout_exercises(id, exercise_id, position, sets, reps_min, reps_max, measure, per_side, load_rule, load_type, percent_1rm, fixed_kg, target_rpe, rest_seconds, tempo, notes, prescription_text, unit_text, equipment, bar_kg)))";

const plannedWeekSchema = z.object({ id: z.uuid(), week_number: z.number().int(), workouts: z.array(plannedWorkoutRowSchema) });

/** The lines of a session in the order of the program: sections by position, lines by position */
function orderedLines(workout: PlannedWorkoutRow): LineRow[] {
  return [...workout.workout_sections].sort((a, b) => a.position - b.position).flatMap((section) => [...section.workout_exercises].sort((a, b) => a.position - b.position));
}

/**
 * Where a session sits in the plan: the lowest position of its sections. Sessions have no position of their own, and an
 * equal position keeps the order the database answered in (the sort is stable). It never depends on the title.
 */
function planPosition(workout: PlannedWorkoutRow): number {
  return Math.min(Number.MAX_SAFE_INTEGER, ...workout.workout_sections.map((section) => section.position));
}

/**
 * The home of the signed in person: today's workout (prescribed and performed, apart), today's check-in and the weekly
 * weight reminder, the latest maxes, the progress of the exercise trained last and the days of the week.
 *
 * Everything is read on the server with the session of the person, so row level security decides what comes back. Every
 * query also names the own person, a coach with consent could otherwise read a client through the policies and that is
 * never "my" dashboard. No service key, no database function. A failed query stops the page (error.tsx): an empty box
 * would pass an outage for "you have nothing yet". An empty answer is an empty state with a next step.
 */
export default async function PrivateHomePage({ params }: Props) {
  const { locale } = await params;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  const userId = auth.user.id;
  const outage = () => new Error("dashboard unavailable");

  const profileResult = await supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone, hide_weight").eq("id", userId).maybeSingle();
  if (profileResult.error) throw outage();
  const profile = profileRowSchema.safeParse(profileResult.data);
  const unit: WeightUnit = profile.success ? profile.data.weight_unit : "kg";
  // The person chose not to see their weight (ADR 0017): it is not read, not drawn and not reminded of
  // Fails closed: a profile that cannot be read as a profile never shows the weight
  const hideWeight = !profile.success || profile.data.hide_weight;
  // Without a usable time zone UTC decides which day is today, as in the check-in page
  const zone = profile.success && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC";
  const today = dayInTimeZone(zone);
  const days = weekDays(today);

  const [programsResult, checkInResult, weightResult, logsResult, maxesResult, correctionsResult, latestSetResult, trendResult, finishedResult, openResult] = await Promise.all([
    supabase.from("programs").select(PROGRAM_COLUMNS).eq("user_id", userId).neq("status", "finished").order("created_at", { ascending: false }).limit(20),
    // The check-ins of the last seven days: today's one is among them, and the count for the key data comes from the same rows
    supabase.from("daily_check_ins").select("checked_on").eq("user_id", userId).gte("checked_on", checkInWindowStart(today)).lte("checked_on", today).limit(CHECK_IN_WINDOW_DAYS * 2),
    hideWeight
      ? Promise.resolve({ data: [], error: null })
      : supabase.from("body_metrics").select("id, measured_on, weight_kg").eq("user_id", userId).not("weight_kg", "is", null).order("measured_on", { ascending: false }).order("id", { ascending: false }).limit(1),
    supabase
      .from("workout_logs")
      .select(WEEK_LOG_COLUMNS)
      .eq("user_id", userId)
      .gte("performed_on", days[0]!)
      .lte("performed_on", days[6]!)
      .eq("set_logs.completed", true)
      .order("performed_on", { ascending: false })
      .order("started_at", { ascending: false })
      .limit(100),
    supabase.from("one_rep_maxes").select(MAX_COLUMNS).eq("user_id", userId).order("measured_on", { ascending: false }).order("created_at", { ascending: false }).limit(MAX_WINDOW),
    correctionRows(supabase, userId),
    supabase
      .from("set_logs")
      .select("exercise_id, workout_logs!inner(performed_on)")
      .eq("workout_logs.user_id", userId)
      .eq("completed", true)
      .order("created_at", { ascending: false })
      .limit(1),
    // The weights of the last 90 days for the small chart, newest first so a limit never cuts the latest ones
    hideWeight
      ? Promise.resolve({ data: [], error: null })
      : supabase
          .from("body_metrics")
          .select("id, measured_on, weight_kg")
          .eq("user_id", userId)
          .not("weight_kg", "is", null)
          .gte("measured_on", weightTrendStart(today))
          .lte("measured_on", today)
          .order("measured_on", { ascending: false })
          .order("id", { ascending: false })
          .limit(WEIGHT_TREND_LIMIT),
    // The most recent workout that was finished, and one still in progress if there is one
    supabase.from("workout_logs").select(FINISHED_LOG_COLUMNS).eq("user_id", userId).not("ended_at", "is", null).order("performed_on", { ascending: false }).order("ended_at", { ascending: false }).limit(1),
    supabase.from("workout_logs").select("id").eq("user_id", userId).is("ended_at", null).order("started_at", { ascending: false }).limit(1),
  ]);
  for (const result of [programsResult, checkInResult, weightResult, logsResult, maxesResult, correctionsResult, latestSetResult, trendResult, finishedResult, openResult]) {
    if (result.error) throw outage();
  }

  const program = pickProgram(parseRows(dashboardProgramSchema, programsResult.data));
  const weekState = program
    ? currentProgramWeek(
        program.starts_on,
        today,
        program.program_weeks.map((row) => row.week_number),
      )
    : ({ kind: "none" } as const);
  const logs = parseRows(weekLogRowSchema, logsResult.data);
  const maxRows = mergeMaxRows(parseRows(maxRowSchema, maxesResult.data), parseRows(maxRowSchema, correctionsResult.data));
  const newestMaxes = [...currentMaxes(maxRows).values()].sort(compareMaxesNewestFirst).slice(0, MAXES_SHOWN);
  const latestExercise = parseRows(z.object({ exercise_id: z.uuid() }), latestSetResult.data)[0]?.exercise_id ?? null;

  // The planned week of the program and the sets of the exercise for the chart, both need the answers above
  const [planResult, historyResult] = await Promise.all([
    program && weekState.kind === "week"
      ? supabase.from("program_weeks").select(PLANNED_WEEK_COLUMNS).eq("program_id", program.id).eq("week_number", weekState.week).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    latestExercise
      ? supabase
          .from("set_logs")
          .select(HISTORY_COLUMNS)
          .eq("exercise_id", latestExercise)
          .eq("workout_logs.user_id", userId)
          .eq("completed", true)
          .order("created_at", { ascending: false })
          .limit(DASHBOARD_HISTORY_LIMIT)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (planResult.error || historyResult.error) throw outage();
  // A week removed between the two queries is a week with no sessions. A row that does not fit the schema is an error
  const planned = planResult.data === null || planResult.data === undefined ? null : plannedWeekSchema.parse(planResult.data);
  const sessions: PlannedWorkoutRow[] = planned?.workouts ?? [];
  const todaysWorkouts = sessions.filter((workout) => workout.weekday === weekdayOf(today)).sort((a, b) => planPosition(a) - planPosition(b));
  const todaysLines = todaysWorkouts.flatMap((workout) => orderedLines(workout));

  // Names of every exercise shown, and the current max of each exercise that has a prescribed line today
  const exerciseIds = [...new Set([...todaysLines.map((line) => line.exercise_id), ...newestMaxes.map((max) => max.exercise_id), ...(latestExercise ? [latestExercise] : [])])];
  const lineExerciseIds = [...new Set(todaysLines.map((line) => line.exercise_id))];
  const [exercisesResult, lineMaxesResult, lineCorrectionsResult] = await Promise.all([
    exerciseIds.length > 0
      ? supabase.from("exercises").select("id, slug, category, default_bar_id, exercise_translations(locale, name)").in("id", exerciseIds)
      : Promise.resolve({ data: [], error: null }),
    lineExerciseIds.length > 0
      ? supabase
          .from("one_rep_maxes")
          .select(MAX_COLUMNS)
          .eq("user_id", userId)
          .in("exercise_id", lineExerciseIds)
          .order("measured_on", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(MAX_WINDOW)
      : Promise.resolve({ data: [], error: null }),
    lineExerciseIds.length > 0 ? correctionRows(supabase, userId, lineExerciseIds) : Promise.resolve({ data: [], error: null }),
  ]);
  for (const result of [exercisesResult, lineMaxesResult, lineCorrectionsResult]) {
    if (result.error) throw outage();
  }
  const exercises = parseRows(exerciseRowSchema, exercisesResult.data);
  // The same rule as the program page and the workout page: the newest max of each exercise, corrections applied
  const maxByExercise = currentMaxes(mergeMaxRows(parseRows(maxRowSchema, lineMaxesResult.data), parseRows(maxRowSchema, lineCorrectionsResult.data)));

  const t = await getTranslations("Dashboard");
  const tp = await getTranslations("Programs");
  const tl = await getTranslations("Log");
  const nameOf = (exerciseId: string) => {
    const exercise = exercises.find((row) => row.id === exerciseId);
    return exercise ? exerciseName(exercise, locale) : tl("unknownExercise");
  };

  /** `5 × 85 kg`: the repetitions (or seconds, meters) and the load in the unit of the person, as the workout page words a set */
  function setText(set: DashboardSet): string {
    const amount = set.reps === null ? "" : tl(`measureValue.${set.measure}`, { value: set.reps });
    const entered = set.entered_value !== null && set.entered_unit !== null ? { value: set.entered_value, unit: set.entered_unit } : undefined;
    const load = set.load_kg === null ? tl("bodyweight") : formatWeight(displayWeight(set.load_kg, unit, entered), unit);
    return amount ? `${amount} × ${load}` : load;
  }

  function lineModel(line: LineRow): TodayLine {
    const performed = setsOfLine(logs, today, line.id);
    const maxKg = maxByExercise.get(line.exercise_id)?.value_kg ?? null;
    return {
      id: line.id,
      name: nameOf(line.exercise_id),
      // The one function the program page uses, so the prescribed load is the same number on both screens
      prescribed: prescriptionText(line, maxKg, unit, tp),
      performed: performed.map(setText),
      state: lineState(line.sets, performed.length),
      done: performed.length,
      planned: line.sets,
    };
  }

  const todayModel: TodayModel = {
    program: program ? { id: program.id, name: program.name } : null,
    week: weekState,
    workouts: todaysWorkouts.map(
      (workout): TodayWorkout => ({
        id: workout.id,
        title: workout.title,
        programId: program?.id ?? "",
        canLog: workout.kind === "gym",
        logId: logs.find((log) => log.workout_id === workout.id && log.performed_on === today)?.id ?? null,
        lines: orderedLines(workout).map(lineModel),
      }),
    ),
  };

  const lastWeight = parseRows(bodyWeightRowSchema, weightResult.data)[0] ?? null;
  const checkInDays = parseRows(checkInDayRowSchema, checkInResult.data);
  const checkIn: CheckInModel = {
    done: checkInDays.some((row) => row.checked_on === today),
    // No weight card at all for a person who hides it
    weight: hideWeight
      ? null
      : {
          // The rule of the check-in page, one function in packages/shared
          due: weightReminderDue(lastWeight?.measured_on ?? null, today),
          last: lastWeight ? { day: formatShortDay(lastWeight.measured_on, locale), days: daysBetween(lastWeight.measured_on, today), text: formatWeight(displayWeight(lastWeight.weight_kg, unit), unit) } : null,
        },
  };

  // Key data: values and dates only. The weight has no change, goal or colour, see ADR 0014 "Dashboard key data"
  const agoOf = (day: string) => {
    const days = daysBetween(day, today);
    return days >= 0 ? days : null;
  };
  const trendPoints = weightTrend(parseRows(weightTrendRowSchema, trendResult.data), today, unit);
  const spark = weightSparkline(trendPoints, today, unit, WEIGHT_SPARK_BOX);
  const trendValues = trendPoints.map((point) => point.value);
  const finishedLog = parseRows(finishedLogRowSchema, finishedResult.data)[0] ?? null;
  const openLog = parseRows(z.object({ id: z.uuid() }), openResult.data)[0] ?? null;
  const keyData: KeyDataModel = {
    hideWeight,
    weight: lastWeight
      ? {
          value: formatWeight(displayWeight(lastWeight.weight_kg, unit), unit),
          day: formatShortDay(lastWeight.measured_on, locale),
          ago: agoOf(lastWeight.measured_on),
          trend: spark
            ? {
                count: trendPoints.length,
                low: formatWeight(Math.min(...trendValues), unit),
                high: formatWeight(Math.max(...trendValues), unit),
                path: spark.path,
                dots: spark.dots,
                rows: trendPoints.map((point) => ({ day: formatShortDay(point.day, locale), text: formatWeight(point.value, unit) })),
              }
            : null,
        }
      : null,
    workout: {
      last: finishedLog ? { id: finishedLog.id, title: finishedLog.workouts?.title ?? null, day: formatShortDay(finishedLog.performed_on, locale), ago: agoOf(finishedLog.performed_on) } : null,
      openId: openLog?.id ?? null,
    },
    checkIns: { count: countCheckInDays(checkInDays, today), total: CHECK_IN_WINDOW_DAYS },
  };

  const maxes: MaxItem[] = newestMaxes.map((max) => ({ id: max.id, name: nameOf(max.exercise_id), weight: maxWeightText(max, unit), day: formatShortDay(max.measured_on, locale) }));

  function progressModel(): ProgressModel {
    const latest = latestExercise ? exercises.find((row) => row.id === latestExercise) : undefined;
    if (!latestExercise || !latest) return null;
    const variants = buildHistory(parseRows(historyRowSchema, historyResult.data).map(toHistorySet));
    // The way of reading that was trained most recently, so the chart follows what the person does now
    const variant = [...variants].sort((a, b) => (b.sessions.at(-1)?.day ?? "").localeCompare(a.sessions.at(-1)?.day ?? "") || b.setCount - a.setCount)[0];
    if (!variant) return null;
    const all = chartSeries(variant, unit);
    const series = all.find((item) => item.id === "topLoad") ?? all.find((item) => item.id === "bestValue");
    if (!series || series.points.length === 0) return null;
    const points = series.points.slice(-SESSIONS_SHOWN);
    const metric = series.id === "topLoad" ? "load" : "value";
    return {
      exerciseId: latestExercise,
      name: exerciseName(latest, locale),
      metric,
      chart: points,
      values: points.map((point) => ({
        day: formatShortDay(point.day, locale),
        text: metric === "load" ? formatWeight(point.value, unit) : tl(`measureValue.${variant.measure}`, { value: point.value }),
      })),
    };
  }

  const week: WeekModel = {
    hasProgram: program !== null && weekState.kind === "week",
    startsOn: weekState.kind === "upcoming" ? weekState.startsOn : null,
    days: buildWeek(today, sessions, logs).map((entry) => {
      const name = weekdayName(entry.weekday, locale);
      return { day: entry.day, name: name.charAt(0).toLocaleUpperCase(locale) + name.slice(1), isToday: entry.isToday, status: entry.status, titles: entry.titles };
    }),
  };

  const name = profile.success ? (profile.data.display_name ?? "").trim() : "";
  const eyebrow = [formatDay(today, locale), weekState.kind === "week" && weekState.fromStart ? t("weekOfProgram", { week: weekState.position, total: weekState.total }) : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex max-w-6xl flex-col gap-7 p-5 sm:p-8 lg:px-12 lg:py-10">
      <header className="flex flex-col gap-2">
        <p className="text-sm font-semibold uppercase tracking-widest text-gray">{eyebrow}</p>
        <h1 className="text-4xl font-bold tracking-tight lg:text-5xl">{name ? t("greeting", { name }) : t("greetingAnonymous")}</h1>
      </header>

      <KeyDataCard model={keyData} />

      <div className="grid items-start gap-5 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <TodayCard model={todayModel} />
        </div>
        <div className="flex flex-col gap-5">
          <CheckInCard model={checkIn} />
        </div>
      </div>

      <div className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-3">
        <MaxesCard items={maxes} />
        <ProgressCard model={progressModel()} />
        <WeekCard model={week} />
      </div>
    </main>
  );
}
