import { bodyWeightRowSchema, menuOfTheDayVisible, targetVisibility, visibleMenuItemColumns, currentMaxes, groupOf, dayInTimeZone, daysBetween, displayWeight, formatWeight, isBackdatedLog, isValidTimeZone, profileRowSchema, weightReminderDue, type WeightUnit } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { KeyData } from "@/components/dashboard/key-data";
import { TodayGrid } from "@/components/dashboard/today-grid";
import { TodayCard } from "@/components/dashboard/today-card";
import { TodayMenuBlock } from "@/components/nutrition/today-menu";
import { TodoList } from "@/components/dashboard/todo-list";
import type { KeyDataModel, Loaded, OpenWorkout, TodayEntry, TodayLine, TodayModel, TodayWorkout, TodoModel, WeekModel } from "@/components/dashboard/types";
import { WeekStrip } from "@/components/dashboard/week-strip";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { redirect } from "@/i18n/navigation";
import {
  buildWeek,
  CHECK_IN_WINDOW_DAYS,
  checkInDayRowSchema,
  checkInWindowStart,
  countCheckInDays,
  currentProgramWeek,
  dashboardProgramSchema,
  FINISHED_LOG_COLUMNS,
  finishedLogRowSchema,
  OPEN_LOG_COLUMNS,
  openLogRowSchema,
  pickProgram,
  PROGRAM_COLUMNS,
  todayAction,
  WEEK_LOG_COLUMNS,
  weekDays,
  weekdayOf,
  weekLogRowSchema,
} from "@/lib/dashboard-data";
import { formatDay, formatShortDay, formatTime, weekdayName, weekdayNarrow } from "@/lib/format";
import { traceBlock } from "@/lib/block-trace";
import { finishSummary } from "@/lib/finish-summary";
import { MAX_COLUMNS, MAX_WINDOW, correctionRows, maxRowSchema, mergeMaxRows } from "@/lib/maxes-data";
import { prescriptionParts } from "@/lib/prescription";
import { selectTodayEntries } from "@/lib/today-entries";
import { plannedWorkoutRowSchema, type LineRow, type PlannedWorkoutRow } from "@/lib/program-data";
import { requireConsent } from "@/lib/consent-gate";
import { loadMenuOfTheDay, type MenuOfTheDay } from "@/lib/nutrition-menus";
import { loadNutritionPreferences } from "@/lib/nutrition-preferences";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { createClient } from "@/lib/supabase/server";
import { exerciseName, exerciseRowSchema, parseRows } from "@/lib/workout-data";

type Props = { params: Promise<{ locale: string }> };

/** How many main lines the Today card lists, the rest is told in one line */
const MAIN_LINES = 3;

const PLANNED_WEEK_COLUMNS =
  "id, week_number, workouts(id, weekday, title, kind, workout_sections(id, position, label, kind, duration_minutes, workout_exercises(id, exercise_id, position, sets, reps_min, reps_max, measure, per_side, load_rule, load_type, percent_1rm, fixed_kg, target_rpe, rest_seconds, tempo, notes, prescription_text, unit_text, equipment, bar_kg, group_label, group_position, group_rounds, group_rest_seconds)))";

const plannedWeekSchema = z.object({ id: z.uuid(), week_number: z.number().int(), workouts: z.array(plannedWorkoutRowSchema) });

/** The lines of a session in the order of the program: sections by position, lines by position */
function orderedLines(workout: PlannedWorkoutRow): LineRow[] {
  return [...workout.workout_sections].sort((a, b) => a.position - b.position).flatMap((section) => [...section.workout_exercises].sort((a, b) => a.position - b.position));
}

/** A line with no sets and no repetitions is a free text note ("10 min of easy bike"), not an exercise with a prescription */
const isNote = (line: LineRow) => line.sets === null && line.reps_min === null;

/**
 * Where a session sits in the plan: the lowest position of its sections. Sessions have no position of their own, and an
 * equal position keeps the order the database answered in (the sort is stable). It never depends on the title.
 */
function planPosition(workout: PlannedWorkoutRow): number {
  return Math.min(Number.MAX_SAFE_INTEGER, ...workout.workout_sections.map((section) => section.position));
}

/**
 * The Today tab of the signed in person: the workout of today with its one filled button, what is still to do, the week
 * and three key data. Page anatomy of ADR 0014: header, primary card, sections with their title on the background.
 *
 * Everything is read on the server with the session of the person, so row level security decides what comes back. Every
 * query also names the own person, a coach with consent could otherwise read a client through the policies and that is
 * never "my" dashboard. No service key, no database function. Each block fails on its own: a failed query turns that block
 * into an error state with a retry link and the rest of the screen still works, it never turns into an empty box that would
 * pass an outage for "you have nothing yet". A planned week that does not fit its schema fails the card and the week the
 * same way (the rest of the page works). A failed block is traced on the server with its name and error code only. Only the
 * profile query stops the page, without it the person's choice to hide the weight is not known. A profile that cannot be
 * read as a profile fails closed: no weight, and no load either, because the unit is unknown. The maxes and the weight chart
 * live in Progress now.
 */
export default async function PrivateHomePage({ params }: Props) {
  const { locale } = await params;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);
  const userId = auth.user.id;

  const profileResult = await supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone, hide_weight").eq("id", userId).maybeSingle();
  if (profileResult.error) throw new Error("dashboard unavailable");
  const profile = profileRowSchema.safeParse(profileResult.data);
  const unit: WeightUnit = profile.success ? profile.data.weight_unit : "kg";
  // The person chose not to see their weight (ADR 0017): it is not read, not drawn and not reminded of
  // Fails closed: a profile that cannot be read as a profile never shows the weight
  const hideWeight = !profile.success || profile.data.hide_weight;
  // Without a usable time zone UTC decides which day is today, as in the check-in page
  const zone = profile.success && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC";
  const today = dayInTimeZone(zone);
  const days = weekDays(today);

  const [programsResult, checkInResult, weightResult, logsResult, finishedResult, openResult] = await Promise.all([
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
    // The most recent workout that was finished, and one still in progress if there is one, wherever it was opened
    supabase.from("workout_logs").select(FINISHED_LOG_COLUMNS).eq("user_id", userId).not("ended_at", "is", null).order("performed_on", { ascending: false }).order("ended_at", { ascending: false }).limit(1),
    supabase.from("workout_logs").select(OPEN_LOG_COLUMNS).eq("user_id", userId).is("ended_at", null).order("started_at", { ascending: false }).limit(1),
  ]);

  const program = programsResult.error ? null : pickProgram(parseRows(dashboardProgramSchema, programsResult.data));
  const weekState = program
    ? currentProgramWeek(
        program.starts_on,
        today,
        program.program_weeks.map((row) => row.week_number),
      )
    : ({ kind: "none" } as const);
  const logs = logsResult.error ? [] : parseRows(weekLogRowSchema, logsResult.data);
  const openLog = openResult.error ? null : (parseRows(openLogRowSchema, openResult.data)[0] ?? null);

  // The planned week of the program, it needs the answers above
  const planResult =
    program && weekState.kind === "week"
      ? await supabase.from("program_weeks").select(PLANNED_WEEK_COLUMNS).eq("program_id", program.id).eq("week_number", weekState.week).maybeSingle()
      : { data: null, error: null };
  // A week removed between the two queries is a week with no sessions. A row that does not fit the schema is an error
  // A malformed planned week fails the Today card and the week only, like a failed query, never the whole tab
  const plannedParse = planResult.error || planResult.data === null || planResult.data === undefined ? null : plannedWeekSchema.safeParse(planResult.data);
  const planned = plannedParse?.success ? plannedParse.data : null;
  const planFailed = Boolean(planResult.error || (plannedParse && !plannedParse.success));
  const sessions: PlannedWorkoutRow[] = planned?.workouts ?? [];
  const todaysWorkouts = sessions.filter((workout) => workout.weekday === weekdayOf(today)).sort((a, b) => planPosition(a) - planPosition(b));

  // The session the card is about: the one that is open, else the first not finished, else the first of the day
  const finishedLogOf = (workoutId: string) => logs.find((log) => log.workout_id === workoutId && log.ended_at !== null) ?? null;
  const primary = todaysWorkouts.find((workout) => workout.id === openLog?.workout_id) ?? todaysWorkouts.find((workout) => finishedLogOf(workout.id) === null) ?? todaysWorkouts[0] ?? null;
  const primaryLines = primary ? orderedLines(primary) : [];
  const exerciseLines = primaryLines.filter((line) => !isNote(line));
  // The main lines, with the groups done back to back kept whole (ADR 0022). Blocks are arranged one at a time: a letter names a group only inside its block
  const selection = selectTodayEntries(
    primary ? [...primary.workout_sections].sort((a, b) => a.position - b.position).map((section) => [...section.workout_exercises].sort((a, b) => a.position - b.position)) : [],
    isNote,
    MAIN_LINES,
  );
  const mainLines = selection.entries.flatMap((entry) => (entry.kind === "line" ? [entry.line] : entry.lines));

  // Names of the exercises shown, and the current max of each one, so the prescribed load is the same number as in the program
  const mainExerciseIds = [...new Set(mainLines.map((line) => line.exercise_id))];
  const [exercisesResult, lineMaxesResult, lineCorrectionsResult] = await Promise.all([
    mainExerciseIds.length > 0 ? supabase.from("exercises").select("id, slug, category, default_bar_id, equipment, default_load_rule, exercise_translations(locale, name)").in("id", mainExerciseIds) : Promise.resolve({ data: [], error: null }),
    mainExerciseIds.length > 0
      ? supabase.from("one_rep_maxes").select(MAX_COLUMNS).eq("user_id", userId).in("exercise_id", mainExerciseIds).order("measured_on", { ascending: false }).order("created_at", { ascending: false }).limit(MAX_WINDOW)
      : Promise.resolve({ data: [], error: null }),
    mainExerciseIds.length > 0 ? correctionRows(supabase, userId, mainExerciseIds) : Promise.resolve({ data: [], error: null }),
  ]);

  const t = await getTranslations("Dashboard");
  const tp = await getTranslations("Programs");
  const tl = await getTranslations("Log");

  const programFailed = Boolean(programsResult.error || planFailed || logsResult.error);
  // The trace keeps only the block and the error code, see lib/block-trace.ts
  for (const [block, error] of [
    ["programs", programsResult.error],
    ["planned-week", planResult.error ?? (plannedParse && !plannedParse.success ? { code: "invalid_shape" } : null)],
    ["workout-logs", logsResult.error],
    ["open-workout", openResult.error],
    ["exercises", exercisesResult.error],
    ["maxes", lineMaxesResult.error ?? lineCorrectionsResult.error],
    ["check-ins", checkInResult.error],
    ["weight", weightResult.error],
    ["last-workout", finishedResult.error],
  ] as const) {
    if (error) traceBlock(block, error);
  }
  const todayFailed = programFailed || Boolean(openResult.error || exercisesResult.error || lineMaxesResult.error || lineCorrectionsResult.error);

  function buildToday(): TodayModel {
    const exercises = parseRows(exerciseRowSchema, exercisesResult.data);
    // The same rule as the program page: the newest max of each exercise, corrections applied
    const maxByExercise = currentMaxes(mergeMaxRows(parseRows(maxRowSchema, lineMaxesResult.data), parseRows(maxRowSchema, lineCorrectionsResult.data)));
    const known = (exerciseId: string) => exercises.find((row) => row.id === exerciseId);
    const nameOf = (exerciseId: string) => {
      const exercise = known(exerciseId);
      return exercise ? exerciseName(exercise, locale) : tl("unknownExercise");
    };

    // The one function the program page uses, in pieces: the sets and repetitions as the big number, the load as support text
    const todayLine = (line: LineRow, inGroup: boolean): TodayLine => {
      const parts = prescriptionParts(line, known(line.exercise_id), maxByExercise.get(line.exercise_id)?.value_kg ?? null, unit, tp);
      // Without a readable profile the unit is unknown: no load is shown, never a kilogram value for a person who may use pounds
      const detail = profile.success ? parts.detail : [line.prescription_text, line.unit_text].filter(Boolean);
      // The place (A1, A2) only for a line drawn inside its group frame: a group of one line is a plain line and has no tag
      const group = inGroup ? groupOf(line) : null;
      return {
        id: line.id,
        name: nameOf(line.exercise_id),
        amount: parts.sets === null ? "" : t("today.amount", { sets: parts.sets, reps: parts.target }),
        detail: detail.join(" · "),
        ...(group ? { position: { label: group.label, position: group.position } } : {}),
      };
    };

    let workout: TodayWorkout | null = null;
    if (primary && program) {
      workout = {
        id: primary.id,
        title: primary.title,
        programId: program.id,
        counts: { blocks: primary.workout_sections.length, exercises: exerciseLines.length, notes: primaryLines.length - exerciseLines.length, groups: selection.groups },
        entries: selection.entries.map((entry): TodayEntry => (entry.kind === "line" ? { kind: "line", line: todayLine(entry.line, false) } : { kind: "group", group: entry.group, lines: entry.lines.map((line) => todayLine(line, true)) })),
        more: primaryLines.length - selection.shown,
      };
    }

    const startedIds = new Set(openLog?.set_logs.filter((set) => set.completed).map((set) => set.workout_exercise_id).filter((value): value is string => value !== null));
    const open: OpenWorkout | null = openLog
      ? {
          id: openLog.id,
          title: openLog.workouts?.title ?? null,
          today: openLog.performed_on === today,
          backdated: isBackdatedLog(openLog.performed_on, openLog.started_at, zone),
          day: formatShortDay(openLog.performed_on, locale),
          time: formatTime(openLog.started_at, locale, zone),
          started: primary && primary.id === openLog.workout_id ? exerciseLines.filter((line) => startedIds.has(line.id)).length : 0,
          total: exerciseLines.length,
          sets: openLog.set_logs.length,
          finish: primary && primary.id === openLog.workout_id ? finishSummary(openLog.set_logs, exerciseLines.map((line) => line.id)) : null,
        }
      : null;

    const finishedLog = primary ? finishedLogOf(primary.id) : null;
    return {
      program: program ? { id: program.id, name: program.name } : null,
      week: weekState,
      workout,
      also: todaysWorkouts.filter((candidate) => candidate.id !== primary?.id).map((candidate) => candidate.title),
      open,
      action: primary ? todayAction({ workoutId: primary.id, canLog: primary.kind === "gym", finished: finishedLog !== null, open: openLog ? { workoutId: openLog.workout_id } : null }) : { kind: "none" },
      finishedLogId: finishedLog?.id ?? null,
    };
  }
  const todayModel: Loaded<TodayModel> = todayFailed ? { ok: false } : { ok: true, value: buildToday() };

  const lastWeight = weightResult.error ? null : (parseRows(bodyWeightRowSchema, weightResult.data)[0] ?? null);
  const checkInDays = checkInResult.error ? [] : parseRows(checkInDayRowSchema, checkInResult.data);
  // Each row fails on its own: the weight read failing keeps the check-in row, and the other way round
  const todoModel: Loaded<TodoModel> = {
    ok: true,
    value: {
      checkIn: checkInResult.error ? { ok: false } : { ok: true, value: checkInDays.some((row) => row.checked_on === today) },
      // No weight reminder at all for a person who hides it. The rule is the check-in page's, one function in packages/shared
      weight: hideWeight
        ? null
        : weightResult.error
          ? { ok: false }
          : {
              ok: true,
              value: {
                due: weightReminderDue(lastWeight?.measured_on ?? null, today),
                last: lastWeight ? { day: formatShortDay(lastWeight.measured_on, locale), days: daysBetween(lastWeight.measured_on, today) } : null,
              },
            },
    },
  };

  const weekModel: Loaded<WeekModel> = programFailed
    ? { ok: false }
    : {
        ok: true,
        value: {
          hasProgram: program !== null && weekState.kind === "week",
          programId: program?.id ?? null,
          startsOn: weekState.kind === "upcoming" ? weekState.startsOn : null,
          days: buildWeek(today, sessions, logs).map((entry) => {
            const name = weekdayName(entry.weekday, locale);
            return {
              day: entry.day,
              name: name.charAt(0).toLocaleUpperCase(locale) + name.slice(1),
              narrow: weekdayNarrow(entry.weekday, locale).toLocaleUpperCase(locale),
              number: Number(entry.day.slice(8)),
              isToday: entry.isToday,
              status: entry.status,
              titles: entry.titles,
            };
          }),
        },
      };

  // Key data: values and dates only. The weight has no change, goal, chart or colour, see ADR 0014 "Dashboard key data"
  const agoOf = (day: string) => {
    const days = daysBetween(day, today);
    return days >= 0 ? days : null;
  };
  const finishedLog = finishedResult.error ? null : (parseRows(finishedLogRowSchema, finishedResult.data)[0] ?? null);
  const keyData: KeyDataModel = {
    weight: hideWeight
      ? null
      : weightResult.error
        ? { ok: false }
        : { ok: true, value: lastWeight ? { value: formatWeight(displayWeight(lastWeight.weight_kg, unit), unit), day: formatShortDay(lastWeight.measured_on, locale), ago: agoOf(lastWeight.measured_on) } : null },
    workout: finishedResult.error
      ? { ok: false }
      : { ok: true, value: finishedLog ? { id: finishedLog.id, title: finishedLog.workouts?.title ?? null, day: formatShortDay(finishedLog.performed_on, locale), ago: agoOf(finishedLog.performed_on) } : null },
    checkIns: checkInResult.error ? { ok: false } : { ok: true, value: { count: countCheckInDays(checkInDays, today), total: CHECK_IN_WINDOW_DAYS } },
  };

  // The menu of today, only when the release switch is on AND the person has nutrition on (the preferences FAIL CLOSED: a row that cannot be read is not "on").
  // It is its own block: a failure shows in words and the rest of the tab works. No value of food is selected (the Today block draws plain lines), and the
  // log is never read here
  let todayMenu: MenuOfTheDay = { state: "none" };
  if (nutritionFeatureEnabled()) {
    const prefs = await loadNutritionPreferences();
    // With calories and macros both hidden the menu of the day is hidden entirely: it is not even read (health reviewer decision 6)
    if (prefs.status === "on" && menuOfTheDayVisible(targetVisibility(prefs))) {
      todayMenu = await loadMenuOfTheDay(supabase, userId, today, visibleMenuItemColumns({ kcal: false, macros: false })).catch((): MenuOfTheDay => ({ state: "error" }));
    }
  }

  const day = formatDay(today, locale);
  return (
    <Page>
      <PageHeader title={t("title")} intro={t("intro", { day: day.charAt(0).toLocaleUpperCase(locale) + day.slice(1) })} />
      <TodayGrid today={<TodayCard model={todayModel} />} todo={<TodoList model={todoModel} />} week={<WeekStrip model={weekModel} />} keyData={<KeyData model={keyData} />} />
      <TodayMenuBlock menu={todayMenu} day={today} />
    </Page>
  );
}
