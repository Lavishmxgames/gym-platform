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
import { getTranslations } from "next-intl/server";
import { ConfirmRemove } from "@/components/confirm-remove";
import { deleteMaxAction } from "@/app/actions/maxes";
import { MaxAnnouncer } from "@/components/max-announcer";
import { MaxCorrectionForm } from "@/components/max-correction-form";
import { MaxForms } from "@/components/max-forms";
import { Button } from "@/components/ui/button";
import { FormMessage, helpClass } from "@/components/ui/field";
import { ChevronIcon } from "@/components/ui/icons";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, panelTitleClass } from "@/components/ui/panel";
import { redirect } from "@/i18n/navigation";
import { formatDay } from "@/lib/format";
import { MAX_COLUMNS, maxWeightText, MAX_WINDOW, correctionRows, maxRowSchema, mergeMaxRows, type MaxRow } from "@/lib/maxes-data";
import { requireConsent } from "@/lib/consent-gate";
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

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);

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
  const tc = await getTranslations("ConfirmRemove");
  const nameOf = (exerciseId: string) => options.find((option) => option.id === exerciseId)?.name ?? t("unknownExercise");

  const weightText = (max: MaxRow) => maxWeightText(max, unit);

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
    <main id="main-content" tabIndex={-1} className="mx-auto flex max-w-3xl flex-col gap-6 p-4 sm:p-8 lg:py-10">
      <PageHeader eyebrow={t("eyebrow")} title={t("title")} intro={t("intro")} />
      <MaxAnnouncer />
      {truncated ? (
        <p role="status" className="rounded-2xl bg-tint px-4 py-3 text-base text-ink">
          {t("truncated", { count: MAX_WINDOW })}
        </p>
      ) : null}
      {error === "delete_failed" ? (
        <FormMessage tone="error" size="base">
          {t("errors.delete_failed")}
        </FormMessage>
      ) : null}

      <Panel aria-labelledby="current-title">
        <h2 id="current-title" className={panelTitleClass}>
          {t("currentTitle")}
        </h2>
        {current.length === 0 ? (
          <p className="text-base text-gray">{t("empty")}</p>
        ) : (
          <ul className="flex flex-col">
            {current.map((max) => (
              <li key={max.id} className="border-b border-gray/25 last:border-b-0">
                <details className="group">
                  <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-3 py-2">
                    <span className="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">{nameOf(max.exercise_id)}</span>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className="flex flex-col items-end text-right">
                        <span className="font-display text-lg font-bold">{weightText(max)}</span>
                        <span className="text-sm text-gray">{t(`sources.${max.source}`)}</span>
                      </span>
                      <ChevronIcon className="text-royal" />
                    </span>
                  </summary>
                  <div className="flex flex-col gap-2 pb-4">
                    <p className={helpClass}>{t("roundedNote")}</p>
                    <table className="w-full text-base">
                      <tbody>
                        {percentTable(max.value_kg, unit).map((row) => (
                          <tr key={row.percent} className="border-t border-gray/25 first:border-t-0">
                            <th scope="row" className="py-1.5 text-left font-normal">
                              {row.percent}%
                            </th>
                            <td className="py-1.5 text-right font-semibold">{formatWeight(displayWeight(row.loadKg, unit), unit)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <MaxForms exercises={options} bars={bars} unit={unit} today={today} />

      {maxes.length > 0 ? (
        <Panel aria-labelledby="history-title">
          <div className="flex flex-col gap-1">
            <h2 id="history-title" className={panelTitleClass}>
              {t("historyTitle")}
            </h2>
            <p className={helpClass}>{t("historyOrder")}</p>
          </div>
          <ul className="flex flex-col">
            {maxes.map((max) => {
              const isReplaced = replaced.has(max.id);
              const isCurrent = !uncertain.has(max.exercise_id) && currentRows.get(max.exercise_id)?.id === max.id;
              return (
                <li key={max.id} className="flex flex-col gap-1 border-b border-gray/25 py-4 first:pt-0 last:border-b-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    <span className={`min-w-0 flex-1 basis-56 text-base [overflow-wrap:anywhere] ${isReplaced ? "text-gray line-through" : ""}`}>
                      {formatDay(max.measured_on, locale)} · {nameOf(max.exercise_id)} · {weightText(max)} · {t(`sources.${max.source}`)}
                    </span>
                    <ConfirmRemove
                      action={deleteMaxAction}
                      fields={{ maxId: max.id }}
                      triggerLabel={t("delete")}
                      triggerName={t("deleteMaxOf", { exercise: nameOf(max.exercise_id), day: formatDay(max.measured_on, locale) })}
                      question={t("deleteMaxQuestion", { exercise: nameOf(max.exercise_id), day: formatDay(max.measured_on, locale) })}
                      confirmLabel={tc("confirm")}
                      cancelLabel={tc("cancel")}
                      look="button"
                    />
                  </div>
                  {isCurrent || isReplaced || max.corrects_id ? (
                    <p className="text-sm font-semibold text-navy">
                      {[isCurrent ? t("currentBadge") : null, max.corrects_id ? t("correctionBadge") : null, isReplaced ? t("replacedBadge") : null]
                        .filter((label): label is string => label !== null)
                        .join(" · ")}
                    </p>
                  ) : null}
                  {isReplaced || uncertain.has(max.exercise_id) ? null : (
                    <details>
                      <summary
                        aria-label={t("correctOf", { exercise: nameOf(max.exercise_id), day: formatDay(max.measured_on, locale) })}
                        className="inline-flex min-h-11 cursor-pointer items-center text-base font-semibold text-royal underline underline-offset-4"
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
        </Panel>
      ) : null}

      <Button href="/app" variant="secondary" className="self-start">
        {t("back")}
      </Button>
    </main>
  );
}
