import { currentMaxes, dayInTimeZone, isValidTimeZone, profileRowSchema, programStartWindow, type WeightUnit } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { z } from "zod";
import { startPlannedWorkoutAction } from "@/app/actions/workouts";
import { ProgramActivation } from "@/components/program-activation";
import { ProgramStatus } from "@/components/program-status";
import { Link, redirect } from "@/i18n/navigation";
import { weekdayName } from "@/lib/format";
import { MAX_COLUMNS, MAX_WINDOW, correctionRows, maxRowSchema, mergeMaxRows } from "@/lib/maxes-data";
import { equipmentText, prescriptionText } from "@/lib/prescription";
import { phaseRowSchema, programRowSchema, weekNumberRowSchema, weekRowSchema, type LineRow, type WeekRow } from "@/lib/program-data";
import { createClient } from "@/lib/supabase/server";
import { exerciseName, exerciseRowSchema, parseRows, type ExerciseRow } from "@/lib/workout-data";

type Props = {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ week?: string | string[]; error?: string; open?: string }>;
};

/**
 * One program, week by week. This shows what is PRESCRIBED. What the person did is in the workout log and is
 * never mixed in. Loads in percent are shown in the unit of the person from their current one rep max.
 * The program is asked for first, with the owner in the query: someone else's id gives 404 and nothing else is read.
 */
export default async function ProgramPage({ params, searchParams }: Props) {
  const { locale, id } = await params;
  const { week, error, open } = await searchParams;
  const openId = z.uuid().safeParse(open);
  const startError = error === "start_failed" || error === "open_workout" ? error : null;
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }

  // Any failed query is an outage, "not found" or an empty week would hide it
  const programResult = await supabase
    .from("programs")
    .select("id, name, goal, status, origin, created_at, starts_on, ends_on")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (programResult.error) throw new Error("program unavailable");
  const program = programRowSchema.safeParse(programResult.data);
  if (!program.success) notFound();

  // The program that is active now, if it is another one: activating this one would finish it, and the person is told first
  const [phasesResult, weeksResult, profileResult, otherActiveResult] = await Promise.all([
    supabase.from("program_phases").select("id, name, kind, first_week, last_week").eq("program_id", id).order("first_week"),
    supabase.from("program_weeks").select("week_number, phase_id").eq("program_id", id).order("week_number"),
    supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone").eq("id", auth.user.id).maybeSingle(),
    program.data.status === "draft"
      ? supabase.from("programs").select("id, name").eq("user_id", auth.user.id).eq("status", "active").neq("id", id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  for (const result of [phasesResult, weeksResult, profileResult, otherActiveResult]) {
    if (result.error) throw new Error("program unavailable");
  }

  const phases = parseRows(phaseRowSchema, phasesResult.data);
  const weekNumbers = parseRows(weekNumberRowSchema, weeksResult.data).map((row) => row.week_number);
  const requested = Number(Array.isArray(week) ? week[0] : week);
  const selected = weekNumbers.includes(requested) ? requested : weekNumbers[0];

  let selectedWeek: WeekRow | null = null;
  if (selected !== undefined) {
    const weekResult = await supabase
      .from("program_weeks")
      .select(
        "id, week_number, notes, core_level, label, target_run_km, workouts(id, weekday, title, kind, workout_sections(id, position, label, kind, duration_minutes, workout_exercises(id, exercise_id, position, sets, reps_min, reps_max, measure, per_side, load_rule, load_type, percent_1rm, fixed_kg, target_rpe, rest_seconds, tempo, notes, prescription_text, unit_text, equipment, bar_kg)))",
      )
      .eq("program_id", id)
      .eq("week_number", selected)
      .maybeSingle();
    if (weekResult.error) throw new Error("program unavailable");
    // A week that was removed between the two queries shows as an empty week, not as a server error
    const parsedWeek = weekRowSchema.safeParse(weekResult.data);
    selectedWeek = parsedWeek.success ? parsedWeek.data : null;
  }

  // Only the exercises of this week, and the newest maximum of each one
  const exerciseIds = [
    ...new Set((selectedWeek?.workouts ?? []).flatMap((w) => w.workout_sections.flatMap((s) => s.workout_exercises.map((line) => line.exercise_id)))),
  ];
  let exercises: ExerciseRow[] = [];
  let maxByExercise = new Map<string, { value_kg: number }>();
  if (exerciseIds.length > 0) {
    const [exercisesResult, maxesResult, correctionsResult] = await Promise.all([
      supabase.from("exercises").select("id, slug, category, default_bar_id, exercise_translations(locale, name)").in("id", exerciseIds),
      supabase
        .from("one_rep_maxes")
        .select(MAX_COLUMNS)
        .eq("user_id", auth.user.id)
        .in("exercise_id", exerciseIds)
        .order("measured_on", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(MAX_WINDOW),
      correctionRows(supabase, auth.user.id, exerciseIds),
    ]);
    for (const result of [exercisesResult, maxesResult, correctionsResult]) {
      if (result.error) throw new Error("program unavailable");
    }
    exercises = parseRows(exerciseRowSchema, exercisesResult.data);
    maxByExercise = currentMaxes(mergeMaxRows(parseRows(maxRowSchema, maxesResult.data), parseRows(maxRowSchema, correctionsResult.data)));
  }

  const profile = profileRowSchema.safeParse(profileResult.data);
  const unit: WeightUnit = profile.success ? profile.data.weight_unit : "kg";
  // Today in the time zone of the person (UTC without a usable one), the same rule as the dashboard and the database
  const zone = profile.success && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC";
  const today = dayInTimeZone(zone);
  const startWindow = programStartWindow(today);
  const otherActive = z.object({ id: z.uuid(), name: z.string() }).safeParse(otherActiveResult.data);
  const t = await getTranslations("Programs");

  const nameOf = (exerciseId: string) => {
    const exercise = exercises.find((row) => row.id === exerciseId);
    return exercise ? exerciseName(exercise, locale) : t("unknownExercise");
  };

  const prescription = (line: LineRow) => prescriptionText(line, maxByExercise.get(line.exercise_id)?.value_kg ?? null, unit, t);

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex max-w-4xl flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">{program.data.name}</h1>
      <ProgramStatus status={program.data.status}>{t(`status.${program.data.status}`)}</ProgramStatus>
      {program.data.goal ? <p className="text-sm text-neutral-600">{program.data.goal}</p> : null}
      <ProgramActivation
        programId={program.data.id}
        status={program.data.status}
        startsOn={program.data.starts_on}
        endsOn={program.data.ends_on}
        today={today}
        min={startWindow.min}
        max={startWindow.max}
        otherActiveName={otherActive.success ? otherActive.data.name : null}
      />
      <p className="text-xs text-neutral-600">{t("prescribedNote")}</p>
      {startError ? (
        <p role="alert" className="text-sm text-red-800">
          {t(`errors.${startError}`)}
          {startError === "open_workout" && openId.success ? (
            <>
              {" "}
              <Link href={`/app/log/${openId.data}`} className="inline-flex min-h-11 items-center underline">
                {t("openWorkoutLink")}
              </Link>
            </>
          ) : null}
        </p>
      ) : null}

      {weekNumbers.length === 0 ? (
        <p className="text-sm text-neutral-600">{t("noWeeks")}</p>
      ) : (
        <nav aria-label={t("weeks")} className="flex flex-wrap gap-2">
          {weekNumbers.map((number) => (
            <Link
              key={number}
              href={`/app/programs/${id}?week=${number}`}
              aria-current={number === selected ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded border px-3 text-sm${number === selected ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-500"}`}
            >
              {t("week", { number })}
            </Link>
          ))}
        </nav>
      )}

      {phases.length > 0 ? (
        <ul className="flex flex-wrap gap-x-4 text-xs text-neutral-600">
          {phases.map((phase) => (
            <li key={phase.id}>
              {phase.name}: {t("weekRange", { first: phase.first_week, last: phase.last_week })}
            </li>
          ))}
        </ul>
      ) : null}

      {selectedWeek ? (
        <section className="flex flex-col gap-4">
          {selectedWeek.label ? <p className="text-sm font-medium">{selectedWeek.label}</p> : null}
          {selectedWeek.notes ? <p className="text-sm">{selectedWeek.notes}</p> : null}
          {selectedWeek.target_run_km !== null ? <p className="text-xs text-neutral-600">{t("runTarget", { km: selectedWeek.target_run_km })}</p> : null}
          {selectedWeek.core_level !== null ? <p className="text-xs text-neutral-600">{t("coreLevel", { level: selectedWeek.core_level })}</p> : null}
          {[...selectedWeek.workouts]
            .sort((a, b) => a.weekday - b.weekday)
            .map((workout) => (
              <article key={workout.id} className="rounded border border-neutral-200 px-4 py-3">
                <h2 className="font-medium">
                  {weekdayName(workout.weekday, locale)}: {workout.title}
                </h2>
                {workout.kind === "gym" && workout.workout_sections.some((section) => section.workout_exercises.length > 0) ? (
                  <form action={startPlannedWorkoutAction} className="mt-2">
                    <input type="hidden" name="workoutId" value={workout.id} />
                    <input type="hidden" name="programId" value={id} />
                    <button type="submit" className="min-h-11 rounded bg-neutral-900 px-3 py-2 text-sm text-white" aria-label={t("startSessionNamed", { title: workout.title })}>
                      {t("startSession")}
                    </button>
                  </form>
                ) : null}
                {[...workout.workout_sections]
                  .sort((a, b) => a.position - b.position)
                  .map((section) => (
                    <div key={section.id} className="mt-3">
                      <h3 className="text-sm font-medium">
                        {section.label}
                        {section.duration_minutes !== null ? ` · ${t("minutes", { minutes: section.duration_minutes })}` : ""}
                      </h3>
                      <ul className="mt-1 flex flex-col gap-1 text-sm">
                        {[...section.workout_exercises]
                          .sort((a, b) => a.position - b.position)
                          .map((line) => (
                            <li key={line.id}>
                              <span className="font-medium">{nameOf(line.exercise_id)}</span>
                              {prescription(line) ? <span className="text-neutral-700"> · {prescription(line)}</span> : null}
                              {equipmentText(line, unit, t) ? <span className="block text-xs text-neutral-600">{equipmentText(line, unit, t)}</span> : null}
                              {line.notes ? <span className="block text-xs text-neutral-600">{line.notes}</span> : null}
                            </li>
                          ))}
                      </ul>
                    </div>
                  ))}
              </article>
            ))}
        </section>
      ) : null}

      <nav aria-label={t("navLabel")} className="flex flex-wrap gap-x-4 text-sm">
        <Link href="/app/maxes" className="inline-flex min-h-11 items-center underline">
          {t("maxes")}
        </Link>
        <Link href="/app/programs" className="inline-flex min-h-11 items-center underline">
          {t("back")}
        </Link>
      </nav>
    </main>
  );
}
