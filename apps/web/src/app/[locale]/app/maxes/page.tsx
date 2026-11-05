import {
  compareMaxesNewestFirst,
  currentMaxes,
  dayInTimeZone,
  displayWeight,
  formatWeight,
  isValidTimeZone,
  percentTable,
  profileRowSchema,
  replacedIds,
  type WeightUnit,
} from "@gym/shared";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { deleteMaxAction } from "@/app/actions/maxes";
import { MaxAnnouncer } from "@/components/max-announcer";
import { MaxCorrectionForm } from "@/components/max-correction-form";
import { MaxForms } from "@/components/max-forms";
import { Link, redirect } from "@/i18n/navigation";
import { formatDay } from "@/lib/format";
import { MAX_COLUMNS, MAX_WINDOW, correctionRows, maxRowSchema, mergeMaxRows, type MaxRow } from "@/lib/maxes-data";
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

  const [maxesResult, correctionsResult, exercisesResult, barsResult, profileResult] = await Promise.all([
    supabase
      .from("one_rep_maxes")
      .select(MAX_COLUMNS)
      .eq("user_id", auth.user.id)
      .order("measured_on", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(MAX_WINDOW),
    correctionRows(supabase, auth.user.id),
    supabase.from("exercises").select("id, slug, category, default_bar_id, exercise_translations(locale, name)").order("slug").limit(1000),
    supabase.from("bars").select("id, name, weight_kg").order("weight_kg", { ascending: false }),
    supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone").eq("id", auth.user.id).maybeSingle(),
  ]);
  // A failed query is an outage, an empty list would invite the person to enter everything again
  for (const result of [maxesResult, correctionsResult, exercisesResult, barsResult, profileResult]) {
    if (result.error) throw new Error("maxes unavailable");
  }

  // The database orders the same way, sorting again keeps the tie rule in one place (packages/shared)
  const windowRows = parseRows(maxRowSchema, maxesResult.data);
  const truncated = windowRows.length >= MAX_WINDOW;
  // Corrections are read apart: one older than the window would leave the row it replaces looking current
  const maxes = mergeMaxRows(windowRows, parseRows(maxRowSchema, correctionsResult.data)).sort(compareMaxesNewestFirst);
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

  /**
   * What the person typed, in the unit they typed it: 80 lb stays 80 lb. When that is not their unit of the profile the
   * equivalent follows in brackets. An estimate has no typed value, it is shown in the unit of the profile.
   */
  function weightText(max: MaxRow): string {
    if (max.entered_value === null || max.entered_unit === null) return formatWeight(displayWeight(max.value_kg, unit), unit);
    const typed = formatWeight(max.entered_value, max.entered_unit);
    return max.entered_unit === unit ? typed : `${typed} (${formatWeight(displayWeight(max.value_kg, unit), unit)})`;
  }

  const today = dayInTimeZone(zone);
  const currentRows = currentMaxes(maxes);
  const current = [...currentRows.values()].sort((a, b) => nameOf(a.exercise_id).localeCompare(nameOf(b.exercise_id), locale));
  const replaced = replacedIds(maxes);
  // When the window is full, older rows may be missing. An exercise whose rows in the window are all replaced (or that
  // has none there) could have a current max we did not read, so it gets no "current" label and no correction
  const windowIds = new Set(windowRows.map((row) => row.id));
  const uncertain = new Set<string>();
  if (truncated) {
    const sure = new Set(maxes.filter((row) => windowIds.has(row.id) && !replaced.has(row.id)).map((row) => row.exercise_id));
    for (const row of maxes) if (!sure.has(row.exercise_id)) uncertain.add(row.exercise_id);
  }

  /** The form of a correction starts from what the row holds now. */
  function correctionStart(max: MaxRow) {
    const start =
      max.entered_value !== null && max.entered_unit !== null
        ? { value: max.entered_value, unit: max.entered_unit }
        : { value: displayWeight(max.value_kg, unit), unit };
    return {
      value: String(start.value),
      unit: start.unit,
      barId: max.bar_id ?? "",
      day: max.measured_on,
      source: max.source === "test" ? ("test" as const) : ("manual" as const),
    };
  }

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-md flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="text-sm text-neutral-600">{t("intro")}</p>
      <MaxAnnouncer />
      {truncated ? <p role="status" className="text-sm text-amber-950">{t("truncated", { count: MAX_WINDOW })}</p> : null}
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

      <MaxForms exercises={options} bars={bars} unit={unit} today={today} />

      {maxes.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-medium">{t("historyTitle")}</h2>
          <p className="text-xs text-neutral-600">{t("historyOrder")}</p>
          <ul className="flex flex-col gap-2 text-sm">
            {maxes.map((max) => {
              const isReplaced = replaced.has(max.id);
              const isCurrent = !uncertain.has(max.exercise_id) && currentRows.get(max.exercise_id)?.id === max.id;
              return (
                <li key={max.id} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className={isReplaced ? "text-neutral-600 line-through" : undefined}>
                      {formatDay(max.measured_on, locale)} · {nameOf(max.exercise_id)} · {weightText(max)} · {t(`sources.${max.source}`)}
                    </span>
                    <form action={deleteMaxAction}>
                      <input type="hidden" name="maxId" value={max.id} />
                      <button type="submit" className="min-h-11 px-2 text-xs underline" aria-label={t("deleteMaxOf", { exercise: nameOf(max.exercise_id), day: formatDay(max.measured_on, locale) })}>
                        {t("delete")}
                      </button>
                    </form>
                  </div>
                  {isCurrent || isReplaced || max.corrects_id ? (
                    <p className="text-xs text-neutral-600">
                      {[isCurrent ? t("currentBadge") : null, max.corrects_id ? t("correctionBadge") : null, isReplaced ? t("replacedBadge") : null]
                        .filter((label): label is string => label !== null)
                        .join(" · ")}
                    </p>
                  ) : null}
                  {isReplaced || uncertain.has(max.exercise_id) ? null : (
                    <details>
                      <summary
                        aria-label={t("correctOf", { exercise: nameOf(max.exercise_id), day: formatDay(max.measured_on, locale) })}
                        className="inline-flex min-h-11 cursor-pointer items-center text-xs underline"
                      >
                        {t("correct")}
                      </summary>
                      <MaxCorrectionForm correctsId={max.id} bars={bars} initial={correctionStart(max)} today={today} unit={unit} />
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <Link href="/app" className="inline-flex min-h-11 items-center text-sm underline">
        {t("back")}
      </Link>
    </main>
  );
}
