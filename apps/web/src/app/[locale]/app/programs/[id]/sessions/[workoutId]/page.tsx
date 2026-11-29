import { currentMaxes, dayInTimeZone, groupOf, isBackdatedLog, isValidTimeZone, pastLogWindow, profileRowSchema, type WeightUnit } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { z } from "zod";
import { StatusChip } from "@/components/ui/status-chip";
import { SessionBlocks, StartPanel } from "@/components/programs/session-view";
import type { Loaded, NoteKind, SessionBlockModel, StartModel } from "@/components/programs/types";
import { BackLink } from "@/components/ui/back-link";
import { AlertIcon } from "@/components/ui/icons";
import { Page } from "@/components/ui/page";
import { TextLink } from "@/components/ui/text-link";
import { redirect } from "@/i18n/navigation";
import { traceBlock } from "@/lib/block-trace";
import { OPEN_LOG_COLUMNS, openLogRowSchema, todayAction } from "@/lib/dashboard-data";
import { formatDay, formatDayMonth, formatDayMonthLong, formatShortDay, formatTime, formatWeekdayDayMonth, weekdayName } from "@/lib/format";
import { MAX_COLUMNS, MAX_WINDOW, correctionRows, maxRowSchema, mergeMaxRows } from "@/lib/maxes-data";
import { equipmentText, prescriptionParts } from "@/lib/prescription";
import { plannedWorkoutRowSchema, programRowSchema, weekNumberRowSchema, type LineRow } from "@/lib/program-data";
import { canLogSession, isNote, orderedSections, sessionCounts, sessionDay, weekIndex } from "@/lib/programs-view";
import { requireConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";
import { exerciseName, exerciseRowSchema, parseRows } from "@/lib/workout-data";

type Props = {
  params: Promise<{ locale: string; id: string; workoutId: string }>;
  /** Where a failed start comes back to: `error` and the id of the workout that is open */
  searchParams?: Promise<{ error?: string; open?: string }>;
};

const SESSION_COLUMNS =
  "id, weekday, title, kind, program_weeks!inner(week_number, program_id), workout_sections(id, position, label, kind, duration_minutes, workout_exercises(id, exercise_id, position, sets, reps_min, reps_max, measure, per_side, load_rule, load_type, percent_1rm, fixed_kg, target_rpe, rest_seconds, tempo, notes, prescription_text, unit_text, equipment, bar_kg, group_label, group_position, group_rounds, group_rest_seconds))";

const sessionSchema = plannedWorkoutRowSchema.extend({ program_weeks: z.object({ week_number: z.number().int(), program_id: z.uuid() }) });
const finishedSchema = z.object({ id: z.uuid() });

/**
 * One session of a program: the numbered blocks, each in its own card, and the start panel. It shows what is PRESCRIBED, in the
 * unit of the person, from their current one rep max: the same numbers as Today and as the log, from `prescriptionParts`.
 *
 * The program is asked for first with the owner in the query, and the session through that program: a session of another program
 * or of someone else is 404 and nothing else is read. The program, the session and the profile stop the page when they fail. The
 * start panel and the blocks fail on their own, each with an error state and a retry link, so one failing never takes the other
 * down. A profile that cannot be read as a profile fails closed: no load and no bar weight, because the unit is unknown, and
 * never a fallback to kilograms. The body weight does not appear on this screen, so the preference to hide it has nothing to hide.
 */
export default async function SessionPage({ params, searchParams }: Props) {
  const { locale, id, workoutId } = await params;
  const { error, open } = await (searchParams ?? Promise.resolve({} as { error?: string; open?: string }));
  const startError = error === "start_failed" || error === "open_workout" || error === "invalid_day" || error === "day_conflict" ? error : null;
  const openId = z.uuid().safeParse(open);
  if (!z.uuid().safeParse(id).success) notFound();
  if (!z.uuid().safeParse(workoutId).success) notFound();

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);
  const userId = auth.user.id;

  const programResult = await supabase.from("programs").select("id, name, goal, status, origin, created_at, starts_on, ends_on").eq("id", id).eq("user_id", userId).maybeSingle();
  if (programResult.error) throw new Error("session unavailable");
  const program = programRowSchema.safeParse(programResult.data);
  if (!program.success) notFound();
  const programRow = program.data;

  const [sessionResult, weeksResult, profileResult] = await Promise.all([
    supabase.from("workouts").select(SESSION_COLUMNS).eq("id", workoutId).eq("program_weeks.program_id", id).maybeSingle(),
    supabase.from("program_weeks").select("week_number, phase_id").eq("program_id", id).order("week_number"),
    supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone").eq("id", userId).maybeSingle(),
  ]);
  if (sessionResult.error || profileResult.error) throw new Error("session unavailable");
  if (sessionResult.data === null || sessionResult.data === undefined) notFound();
  const parsedSession = sessionSchema.safeParse(sessionResult.data);
  // A row that does not fit the schema is a change in the table, it must not pass as "not found"
  if (!parsedSession.success) throw new Error("session unavailable");
  const session = parsedSession.data;
  if (weeksResult.error) traceBlock("program-weeks", weeksResult.error);

  const profile = profileRowSchema.safeParse(profileResult.data);
  const unit: WeightUnit = profile.success ? profile.data.weight_unit : "kg";
  const zone = profile.success && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC";
  const today = dayInTimeZone(zone);

  const sections = orderedSections(session.workout_sections);
  const lines: LineRow[] = sections.flatMap((section) => [...section.workout_exercises].sort((a, b) => a.position - b.position));
  const exerciseLines = lines.filter((line) => !isNote(line));
  const exerciseIds = [...new Set(lines.map((line) => line.exercise_id))];
  const canLog = canLogSession(session);

  const [openResult, finishedResult, exercisesResult, maxesResult, correctionsResult] = await Promise.all([
    supabase.from("workout_logs").select(OPEN_LOG_COLUMNS).eq("user_id", userId).is("ended_at", null).order("started_at", { ascending: false }).limit(1),
    supabase.from("workout_logs").select("id").eq("user_id", userId).eq("workout_id", workoutId).not("ended_at", "is", null).order("ended_at", { ascending: false }).limit(1),
    exerciseIds.length > 0 ? supabase.from("exercises").select("id, slug, category, default_bar_id, equipment, default_load_rule, exercise_translations(locale, name)").in("id", exerciseIds) : Promise.resolve({ data: [], error: null }),
    exerciseIds.length > 0
      ? supabase.from("one_rep_maxes").select(MAX_COLUMNS).eq("user_id", userId).in("exercise_id", exerciseIds).order("measured_on", { ascending: false }).order("created_at", { ascending: false }).limit(MAX_WINDOW)
      : Promise.resolve({ data: [], error: null }),
    exerciseIds.length > 0 ? correctionRows(supabase, userId, exerciseIds) : Promise.resolve({ data: [], error: null }),
  ]);
  for (const [block, error] of [
    ["open-workout", openResult.error],
    ["finished-workout", finishedResult.error],
    ["exercises", exercisesResult.error],
    ["maxes", maxesResult.error ?? correctionsResult.error],
  ] as const) {
    if (error) traceBlock(block, error);
  }

  const t = await getTranslations("Programs.session");
  const tp = await getTranslations("Programs");

  // The date of the session, when the program has one. A draft is not dated
  const weekNumbers = weeksResult.error ? [] : parseRows(weekNumberRowSchema, weeksResult.data).map((row) => row.week_number);
  const dated = programRow.status !== "draft" && weekNumbers.length > 0;
  const index = weekIndex(weekNumbers, session.program_weeks.week_number);
  const day = dated && index >= 0 ? sessionDay(programRow.starts_on, index, session.weekday) : null;
  const capital = (text: string) => text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  const counts = sessionCounts(session);
  const list = new Intl.ListFormat(locale, { type: "conjunction", style: "long" });
  const summary = list.format(
    [counts.blocks > 0 ? t("blocks", { count: counts.blocks }) : null, counts.exercises > 0 ? t("exercises", { count: counts.exercises }) : null, counts.notes > 0 ? t("notes", { count: counts.notes }) : null].filter(
      (part): part is string => part !== null,
    ),
  );

  // A past session of a routine under way or finished: the person chooses the day it was done (issue 325)
  function pastChoice(): StartModel["past"] {
    const window = pastLogWindow({ startsOn: programRow.starts_on ?? null, status: programRow.status }, today);
    if (!window || day === null || day >= today || day < window.min) return null;
    const written = (value: string) => ({ day: value, text: formatWeekdayDayMonth(value, locale), short: formatDayMonth(value, locale) });
    // Both ends carry the year when the routine started in another one
    const bound = window.min.slice(0, 4) === window.max.slice(0, 4) ? formatDayMonthLong : formatShortDay;
    return { planned: written(day), today: written(today), min: window.min, minText: bound(window.min, locale), maxText: bound(window.max, locale) };
  }

  function buildStart(): Loaded<StartModel> {
    if (openResult.error || finishedResult.error) return { ok: false };
    const openParsed = z.array(openLogRowSchema).safeParse(openResult.data ?? []);
    const finishedParsed = z.array(finishedSchema).safeParse(finishedResult.data ?? []);
    if (!openParsed.success || !finishedParsed.success) {
      traceBlock("start-panel", { code: "invalid_shape" });
      return { ok: false };
    }
    const log = openParsed.data[0] ?? null;
    const startedIds = new Set(log?.set_logs.filter((set) => set.completed).map((set) => set.workout_exercise_id).filter((value): value is string => value !== null));
    const finishedLog = finishedParsed.data[0] ?? null;
    return {
      ok: true,
      value: {
        workoutId: session.id,
        programId: programRow.id,
        title: session.title,
        action: todayAction({ workoutId: session.id, canLog, finished: finishedLog !== null, open: log ? { workoutId: log.workout_id } : null }),
        open: log
          ? {
              id: log.id,
              title: log.workouts?.title ?? null,
              today: log.performed_on === today,
              backdated: isBackdatedLog(log.performed_on, log.started_at, zone),
              day: formatShortDay(log.performed_on, locale),
              time: formatTime(log.started_at, locale, zone),
              started: log.workout_id === session.id ? exerciseLines.filter((line) => startedIds.has(line.id)).length : 0,
              total: exerciseLines.length,
              sets: log.set_logs.length,
            }
          : null,
        finishedLogId: finishedLog?.id ?? null,
        past: pastChoice(),
      },
    };
  }

  function buildBlocks(): Loaded<SessionBlockModel[]> {
    if (exercisesResult.error || maxesResult.error || correctionsResult.error) return { ok: false };
    const exercises = parseRows(exerciseRowSchema, exercisesResult.data);
    const maxByExercise = currentMaxes(mergeMaxRows(parseRows(maxRowSchema, maxesResult.data), parseRows(maxRowSchema, correctionsResult.data)));
    const known = (exerciseId: string) => exercises.find((row) => row.id === exerciseId);
    const nameOf = (exerciseId: string) => {
      const exercise = known(exerciseId);
      return exercise ? exerciseName(exercise, locale) : tp("unknownExercise");
    };
    const noteKind = (line: LineRow, sectionKind: string): NoteKind => (session.kind === "run" ? "run" : known(line.exercise_id)?.category === "mobility" || sectionKind === "mobility" ? "mobility" : "text");

    return {
      ok: true,
      value: sections.map((section, position) => ({
        id: section.id,
        number: position + 1,
        label: section.label,
        minutes: section.duration_minutes,
        lines: [...section.workout_exercises]
          .sort((a, b) => a.position - b.position)
          .map((line) => {
            if (isNote(line)) {
              return { kind: "note" as const, id: line.id, note: noteKind(line, section.kind), name: nameOf(line.exercise_id), text: line.prescription_text ?? line.notes ?? "", group: groupOf(line) };
            }
            // The one function the program, Today and the log use, in pieces: sets and reps as the big number, the rest as support
            const parts = prescriptionParts(line, known(line.exercise_id), maxByExercise.get(line.exercise_id)?.value_kg ?? null, unit, tp);
            // Without a readable profile the unit is unknown: no load and no bar weight, never a kilogram value for someone who may use pounds
            const detail = profile.success ? parts.detail : [line.prescription_text, line.unit_text].filter(Boolean);
            const support = [profile.success ? equipmentText(line, unit, tp) : (line.equipment ?? ""), parts.rest].filter(Boolean).join(" · ");
            return {
              kind: "lift" as const,
              id: line.id,
              name: nameOf(line.exercise_id),
              amount: parts.sets === null ? "" : t("amount", { sets: parts.sets, reps: parts.target }),
              detail: detail.join(" · "),
              support,
              cue: line.notes,
              group: groupOf(line),
            };
          }),
      })),
    };
  }

  const start = buildStart();
  const blocks = buildBlocks();
  const weekLink = `/app/programs/${id}?week=${session.program_weeks.week_number}&day=${session.weekday}`;
  const dayText = day ? capital(formatDay(day, locale)) : capital(weekdayName(session.weekday, locale));

  return (
    <Page>
      <div className="flex flex-col gap-2">
        <BackLink href={weekLink}>{t("back", { program: programRow.name, week: session.program_weeks.week_number })}</BackLink>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className="min-w-0 text-title font-bold tracking-tight text-ink [overflow-wrap:anywhere] sm:text-title-md lg:text-title-lg">{session.title}</h1>
            {day === today ? <StatusChip state="active">{t("todayChip")}</StatusChip> : null}
          </div>
          <p className="max-w-prose text-base text-gray">{[dayText, summary].filter(Boolean).join(". ")}</p>
        </div>
      </div>
      {startError ? (
        <p role="alert" className="flex flex-wrap items-start gap-x-2 text-base text-ink">
          <AlertIcon className="mt-0.5 text-danger" />
          <span>{tp(`errors.${startError}`)}</span>
          {startError === "open_workout" && openId.success ? <TextLink href={`/app/log/${openId.data}`}>{tp("openWorkoutLink")}</TextLink> : null}
        </p>
      ) : null}
      <div className="grid gap-7 sm:gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-10">
        <StartPanel model={start} programId={id} />
        <SessionBlocks blocks={blocks} programId={id} />
      </div>
    </Page>
  );
}
