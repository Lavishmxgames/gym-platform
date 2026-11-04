import { displayWeight, formatWeight, profileRowSchema, type WeightUnit } from "@gym/shared";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { z } from "zod";
import { deleteSetAction, finishWorkoutAction } from "@/app/actions/workouts";
import { SetForm } from "@/components/set-form";
import { Link, redirect } from "@/i18n/navigation";
import { formatDay } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import {
  barRowSchema,
  exerciseName,
  exerciseRowSchema,
  parseRows,
  setRowSchema,
  workoutLogRowSchema,
  type SetRow,
} from "@/lib/workout-data";

type Props = {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ error?: string }>;
};

/**
 * One workout: the sets so far and a form to add another. The id of the address is only a lookup key.
 * The workout is asked for with the own id of the person, a coach who can read a client through row level
 * security must not see it here as if it were theirs. A workout that is not the own one is simply not there.
 */
export default async function WorkoutPage({ params, searchParams }: Props) {
  const { locale, id } = await params;
  const { error } = await searchParams;
  setRequestLocale(locale);
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }

  const [logResult, setsResult, exercisesResult, barsResult, profileResult] = await Promise.all([
    supabase.from("workout_logs").select("id, performed_on, started_at, ended_at").eq("id", id).eq("user_id", auth.user.id).maybeSingle(),
    supabase
      .from("set_logs")
      .select("id, exercise_id, set_number, reps, load_kg, bar_kg, entered_value, entered_unit, rpe")
      .eq("workout_log_id", id)
      .order("created_at")
      .order("set_number"),
    supabase.from("exercises").select("id, slug, category, default_bar_id, exercise_translations(locale, name)").order("slug").limit(1000),
    supabase.from("bars").select("id, name, weight_kg").order("weight_kg", { ascending: false }),
    supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone").eq("id", auth.user.id).maybeSingle(),
  ]);

  // Any failed query is an outage. Showing "not found" or "no sets" would hide it, and an empty list of sets
  // invites the person to enter them again
  for (const result of [logResult, setsResult, exercisesResult, barsResult, profileResult]) {
    if (result.error) throw new Error("workout unavailable");
  }

  const log = workoutLogRowSchema.safeParse(logResult.data);
  if (!log.success) notFound();

  const sets = parseRows(setRowSchema, setsResult.data);
  const exercises = parseRows(exerciseRowSchema, exercisesResult.data);
  const bars = parseRows(barRowSchema, barsResult.data).map((bar) => ({ id: bar.id, name: bar.name, weightKg: bar.weight_kg }));
  const profile = profileRowSchema.safeParse(profileResult.data);
  const unit: WeightUnit = profile.success ? profile.data.weight_unit : "kg";

  const options = exercises
    .map((exercise) => ({
      id: exercise.id,
      name: exerciseName(exercise, locale),
      category: exercise.category,
      defaultBarId: exercise.default_bar_id,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));

  const t = await getTranslations("Log");

  // Exercises in the order they were first done, sets in their own order
  const byExercise = new Map<string, SetRow[]>();
  for (const set of sets) byExercise.set(set.exercise_id, [...(byExercise.get(set.exercise_id) ?? []), set]);
  const nameOf = (exerciseId: string) => options.find((option) => option.id === exerciseId)?.name ?? t("unknownExercise");

  /** In the unit of the person, keeping the value they typed when it was typed in that same unit. */
  function weightText(set: SetRow): string {
    if (set.load_kg === null) return "";
    const entered = set.entered_value !== null && set.entered_unit !== null ? { value: set.entered_value, unit: set.entered_unit } : undefined;
    return formatWeight(displayWeight(set.load_kg, unit, entered), unit);
  }

  const finished = log.data.ended_at !== null;
  const errorKey = error === "delete_failed" || error === "finish_failed" ? error : null;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">{formatDay(log.data.performed_on, locale)}</h1>
      {finished ? <p className="text-sm text-neutral-600">{t("finishedNotice")}</p> : null}
      {errorKey ? <p className="text-sm text-red-700">{t(`errors.${errorKey}`)}</p> : null}

      {sets.length === 0 ? (
        <p className="text-sm text-neutral-600">{t("noSets")}</p>
      ) : (
        <div className="flex flex-col gap-4">
          {[...byExercise.entries()].map(([exerciseId, rows]) => (
            <section key={exerciseId}>
              <h2 className="font-medium">{nameOf(exerciseId)}</h2>
              <ol className="mt-1 flex flex-col gap-1 text-sm">
                {rows.map((set) => (
                  <li key={set.id} className="flex items-center justify-between">
                    <span>
                      {set.set_number}. {set.reps} × {weightText(set)}
                      {set.bar_kg ? ` · ${t("withBar", { weight: formatWeight(displayWeight(set.bar_kg, unit), unit) })}` : ""}
                      {set.rpe !== null ? ` · RPE ${set.rpe}` : ""}
                    </span>
                    <form action={deleteSetAction}>
                      <input type="hidden" name="setId" value={set.id} />
                      <input type="hidden" name="workoutLogId" value={log.data.id} />
                      <button type="submit" className="text-xs underline" aria-label={t("deleteSet")}>
                        {t("delete")}
                      </button>
                    </form>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}

      {finished ? null : <SetForm workoutLogId={log.data.id} exercises={options} bars={bars} unit={unit} />}

      <div className="flex items-center gap-4 text-sm">
        {finished ? null : (
          <form action={finishWorkoutAction}>
            <input type="hidden" name="workoutLogId" value={log.data.id} />
            <button type="submit" className="rounded border border-neutral-300 px-4 py-2">
              {t("finish")}
            </button>
          </form>
        )}
        <Link href="/app/log" className="underline">
          {t("back")}
        </Link>
      </div>
    </main>
  );
}
