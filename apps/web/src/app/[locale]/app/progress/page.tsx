import { getTranslations, setRequestLocale } from "next-intl/server";
import { z } from "zod";
import { Link, redirect } from "@/i18n/navigation";
import { formatShortDay } from "@/lib/format";
import { HISTORY_LIMIT } from "@/lib/history-data";
import { createClient } from "@/lib/supabase/server";
import { exerciseName, exerciseRowSchema, parseRows } from "@/lib/workout-data";

type Props = { params: Promise<{ locale: string }> };

const listRowSchema = z.object({
  exercise_id: z.uuid(),
  workout_logs: z.object({ performed_on: z.string() }),
});

/**
 * Exercises the signed in person has performed, newest first. The query names the own person explicitly: a coach
 * with consent can read the workouts of a client through row level security, and those are not the personal history.
 */
export default async function ProgressPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }

  const [setsResult, exercisesResult] = await Promise.all([
    supabase
      .from("set_logs")
      .select("exercise_id, workout_logs!inner(performed_on)")
      .eq("workout_logs.user_id", auth.user.id)
      .eq("completed", true)
      .order("created_at", { ascending: false })
      .limit(HISTORY_LIMIT),
    supabase.from("exercises").select("id, slug, category, default_bar_id, exercise_translations(locale, name)").order("slug").limit(1000),
  ]);
  // A failed query is an outage, an empty list would tell the person their history is gone
  if (setsResult.error || exercisesResult.error) throw new Error("progress unavailable");

  const rows = parseRows(listRowSchema, setsResult.data);
  const exercises = parseRows(exerciseRowSchema, exercisesResult.data);
  const truncated = rows.length >= HISTORY_LIMIT;

  const summary = new Map<string, { sets: number; lastDay: string }>();
  for (const row of rows) {
    const held = summary.get(row.exercise_id);
    const day = row.workout_logs.performed_on;
    summary.set(row.exercise_id, { sets: (held?.sets ?? 0) + 1, lastDay: held && held.lastDay > day ? held.lastDay : day });
  }
  const items = exercises
    .flatMap((exercise) => {
      const found = summary.get(exercise.id);
      return found ? [{ id: exercise.id, name: exerciseName(exercise, locale), ...found }] : [];
    })
    .sort((a, b) => (a.lastDay < b.lastDay ? 1 : a.lastDay > b.lastDay ? -1 : a.name.localeCompare(b.name, locale)));

  const t = await getTranslations("Progress");

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-md flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="text-sm text-neutral-700">{t("intro")}</p>
      {truncated ? <p className="text-sm text-neutral-700">{t("truncated", { limit: HISTORY_LIMIT })}</p> : null}

      {items.length === 0 ? (
        <p className="text-sm text-neutral-700">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.id}>
              <Link href={`/app/progress/${item.id}`} className="flex min-h-11 items-center justify-between gap-3 rounded border border-neutral-200 px-4 py-3">
                <span>{item.name}</span>
                <span className="text-right text-sm text-neutral-700">
                  {t("setCount", { count: item.sets })} · {formatShortDay(item.lastDay, locale)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Link href="/app" className="inline-flex min-h-11 items-center text-sm underline">
        {t("back")}
      </Link>
    </main>
  );
}
