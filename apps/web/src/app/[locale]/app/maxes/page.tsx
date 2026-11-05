import {
  currentMaxes,
  dayInTimeZone,
  displayWeight,
  formatWeight,
  isValidTimeZone,
  percentTable,
  profileRowSchema,
  type WeightUnit,
} from "@gym/shared";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { deleteMaxAction } from "@/app/actions/maxes";
import { MaxForms } from "@/components/max-forms";
import { Link, redirect } from "@/i18n/navigation";
import { formatDay } from "@/lib/format";
import { maxRowSchema, type MaxRow } from "@/lib/maxes-data";
import { createClient } from "@/lib/supabase/server";
import { barRowSchema, exerciseName, exerciseRowSchema, parseRows } from "@/lib/workout-data";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string }>;
};

/**
 * One rep maxes of the signed in person and the loads that follow from them. Every query is limited to the own
 * rows: a coach with consent can read the maxes of a client through row level security, and those are not shown
 * here as if they were theirs.
 */
export default async function MaxesPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { error } = await searchParams;
  setRequestLocale(locale);

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }

  const [maxesResult, exercisesResult, barsResult, profileResult] = await Promise.all([
    supabase
      .from("one_rep_maxes")
      .select("id, exercise_id, value_kg, entered_value, entered_unit, bar_id, measured_on, source, created_at")
      .eq("user_id", auth.user.id)
      .order("measured_on", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500),
    supabase.from("exercises").select("id, slug, category, default_bar_id, exercise_translations(locale, name)").order("slug").limit(1000),
    supabase.from("bars").select("id, name, weight_kg").order("weight_kg", { ascending: false }),
    supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone").eq("id", auth.user.id).maybeSingle(),
  ]);
  // A failed query is an outage, an empty list would invite the person to enter everything again
  for (const result of [maxesResult, exercisesResult, barsResult, profileResult]) {
    if (result.error) throw new Error("maxes unavailable");
  }

  const maxes = parseRows(maxRowSchema, maxesResult.data);
  const exercises = parseRows(exerciseRowSchema, exercisesResult.data);
  const bars = parseRows(barRowSchema, barsResult.data).map((bar) => ({ id: bar.id, name: bar.name, weightKg: bar.weight_kg }));
  const profile = profileRowSchema.safeParse(profileResult.data);
  const unit: WeightUnit = profile.success ? profile.data.weight_unit : "kg";
  const zone = profile.success && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC";

  const options = exercises
    .map((exercise) => ({
      id: exercise.id,
      name: exerciseName(exercise, locale),
      category: exercise.category,
      defaultBarId: exercise.default_bar_id,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
  const t = await getTranslations("Maxes");
  const nameOf = (exerciseId: string) => options.find((option) => option.id === exerciseId)?.name ?? t("unknownExercise");

  /** In the unit of the person, keeping the value that was typed when it was typed in that same unit. */
  function weightText(max: MaxRow): string {
    const entered = max.entered_value !== null && max.entered_unit !== null ? { value: max.entered_value, unit: max.entered_unit } : undefined;
    return formatWeight(displayWeight(max.value_kg, unit, entered), unit);
  }

  const current = [...currentMaxes(maxes).values()].sort((a, b) => nameOf(a.exercise_id).localeCompare(nameOf(b.exercise_id), locale));

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-md flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="text-sm text-neutral-600">{t("intro")}</p>
      {error === "delete_failed" ? <p className="text-sm text-red-700">{t("errors.delete_failed")}</p> : null}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">{t("currentTitle")}</h2>
        {current.length === 0 ? (
          <p className="text-sm text-neutral-600">{t("empty")}</p>
        ) : (
          current.map((max) => (
            <details key={max.id} className="rounded border border-neutral-200 px-4 py-3">
              <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2">
                <span className="font-medium">{nameOf(max.exercise_id)}</span>
                <span className="text-sm">
                  {weightText(max)} · {t(`sources.${max.source}`)}
                </span>
              </summary>
              <p className="mt-2 text-xs text-neutral-600">{t("roundedNote")}</p>
              <table className="mt-2 w-full text-sm">
                <tbody>
                  {percentTable(max.value_kg, unit).map((row) => (
                    <tr key={row.percent}>
                      <th scope="row" className="py-0.5 text-left font-normal">
                        {row.percent}%
                      </th>
                      <td className="py-0.5 text-right">{formatWeight(displayWeight(row.loadKg, unit), unit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          ))
        )}
      </section>

      <MaxForms exercises={options} bars={bars} unit={unit} today={dayInTimeZone(zone)} />

      {maxes.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-medium">{t("historyTitle")}</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {maxes.map((max) => (
              <li key={max.id} className="flex items-center justify-between gap-2">
                <span>
                  {formatDay(max.measured_on, locale)} · {nameOf(max.exercise_id)} · {weightText(max)} · {t(`sources.${max.source}`)}
                </span>
                <form action={deleteMaxAction}>
                  <input type="hidden" name="maxId" value={max.id} />
                  <button type="submit" className="min-h-11 px-2 text-xs underline" aria-label={t("deleteMax")}>
                    {t("delete")}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <Link href="/app" className="inline-flex min-h-11 items-center text-sm underline">
        {t("back")}
      </Link>
    </main>
  );
}
