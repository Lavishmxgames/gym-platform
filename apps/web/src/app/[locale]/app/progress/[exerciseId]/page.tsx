import { buildHistory, profileRowSchema, type WeightUnit } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { z } from "zod";
import { HistoryVariant } from "@/components/history-variant";
import { Link, redirect } from "@/i18n/navigation";
import { HISTORY_COLUMNS, HISTORY_LIMIT, historyRowSchema, toHistorySet } from "@/lib/history-data";
import { requireConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";
import { exerciseName, exerciseRowSchema, parseRows } from "@/lib/workout-data";

type Props = { params: Promise<{ locale: string; exerciseId: string }> };

/**
 * History of one exercise: performed sets, records and charts in the unit of the person. The sets are asked for
 * with the own id of the person, a coach who can read a client through row level security must not see them here
 * as if they were theirs. Only what was performed is read, never the prescription of a program.
 */
export default async function ExerciseProgressPage({ params }: Props) {
  const { locale, exerciseId } = await params;
  if (!z.uuid().safeParse(exerciseId).success) notFound();

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);

  const [setsResult, exerciseResult, profileResult] = await Promise.all([
    supabase
      .from("set_logs")
      .select(HISTORY_COLUMNS)
      .eq("exercise_id", exerciseId)
      .eq("workout_logs.user_id", auth.user.id)
      .eq("completed", true)
      // By the day of the workout, so a past session counts on its day and the limit leaves out the oldest days
      .order("workout_logs(performed_on)", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(HISTORY_LIMIT),
    supabase.from("exercises").select("id, slug, category, default_bar_id, equipment, default_load_rule, exercise_translations(locale, name)").eq("id", exerciseId).maybeSingle(),
    supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone").eq("id", auth.user.id).maybeSingle(),
  ]);
  // A failed query is an outage. "Not found" or an empty chart would hide it and make the history look lost
  if (setsResult.error || exerciseResult.error || profileResult.error) throw new Error("progress unavailable");

  const exercise = exerciseRowSchema.safeParse(exerciseResult.data);
  if (!exercise.success) notFound();

  const rows = parseRows(historyRowSchema, setsResult.data);
  const truncated = rows.length >= HISTORY_LIMIT;
  // The unit decides every number on the page. A missing or unreadable profile is an error, not a silent kilogram
  const profile = profileRowSchema.safeParse(profileResult.data);
  if (!profile.success) throw new Error("progress unavailable");
  const unit: WeightUnit = profile.data.weight_unit;
  const variants = buildHistory(rows.map(toHistorySet));

  const t = await getTranslations("Progress");

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex max-w-3xl flex-col gap-8 p-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">{exerciseName(exercise.data, locale)}</h1>
        <p className="text-sm text-neutral-700">{t("unitNote", { unit })}</p>
        <p className="text-xs text-neutral-700">{t("performedNote")}</p>
      </div>
      {truncated ? <p className="text-sm text-neutral-700">{t("truncated", { limit: HISTORY_LIMIT })}</p> : null}

      {variants.length === 0 ? (
        <p className="text-sm text-neutral-700">{t("emptyExercise")}</p>
      ) : (
        variants.map((variant, index) => <HistoryVariant key={variant.key} variant={variant} exercise={exercise.data} unit={unit} locale={locale} index={index} />)
      )}

      <Link href="/app/progress" className="inline-flex min-h-11 items-center text-sm underline">
        {t("backToList")}
      </Link>
    </main>
  );
}
