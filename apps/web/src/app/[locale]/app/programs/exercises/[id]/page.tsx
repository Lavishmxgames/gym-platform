import { displayWeight, EXERCISE_LIBRARY, formatWeight, weightUnitSchema, type WeightUnit } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ExerciseFacts, ExerciseUsage, FigurePlaceholder, OwnActions } from "@/components/exercises/exercise-detail";
import { OwnChip } from "@/components/exercises/exercise-list";
import type { ExerciseDetailModel, ExerciseUsageModel } from "@/components/exercises/types";
import { BackLink } from "@/components/ui/back-link";
import { CheckIcon, AlertIcon } from "@/components/ui/icons";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { Section } from "@/components/ui/section";
import { redirect } from "@/i18n/navigation";
import { traceBlock } from "@/lib/block-trace";
import { buildMergeOptions, DETAIL_COLUMNS, detailRowSchema, isOwn, localizedName, MERGE_OPTION_COLUMNS, mergeOptionRowSchema } from "@/lib/exercise-library";
import { countExerciseUsage, routinesUsing } from "@/lib/exercise-usage";
import { requireConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ saved?: string; merged?: string; error?: string }>;
};

const ERRORS = ["in_use", "delete_failed", "confirm_needed", "merge_conflict", "merge_blocked", "target_invalid", "merge_failed"] as const;

/**
 * One exercise, public or own. Public ones are read only for everyone. Own ones (private, created by the person) show Edit and
 * Delete. The exercise is the page: when it cannot be read the page stops (a missing, foreign or malformed id is a 404, an outage
 * is an error). Everything else fails alone: where it is used, and the weight of the default bar, which needs the unit of the
 * profile and never falls back to kilograms. Row level security shows only public and own exercises, and the row is checked again.
 */
export default async function ExerciseDetailPage({ params, searchParams }: Props) {
  const { locale, id } = await params;
  const { saved, merged, error } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);
  const userId = auth.user.id;

  const result = await supabase.from("exercises").select(DETAIL_COLUMNS).eq("id", id).maybeSingle();
  if (result.error) throw new Error("exercise unavailable");
  const row = detailRowSchema.safeParse(result.data);
  if (!row.success || !(row.data.is_public || isOwn(row.data, userId))) notFound();
  const exercise = row.data;
  const own = isOwn(exercise, userId);

  let unit: WeightUnit | null = null;
  if (exercise.bars) {
    const profile = await supabase.from("profiles").select("weight_unit").eq("id", userId).maybeSingle();
    const parsedUnit = profile.error ? null : z.object({ weight_unit: weightUnitSchema }).safeParse(profile.data);
    if (profile.error) traceBlock("exercise-profile", profile.error);
    else if (parsedUnit && !parsedUnit.success) traceBlock("exercise-profile", { code: "invalid_shape" });
    unit = parsedUnit?.success ? parsedUnit.data.weight_unit : null;
  }

  const [counts, routines] = await Promise.all([countExerciseUsage(supabase, userId, id), routinesUsing(supabase, userId, id)]);
  if (counts === null) traceBlock("exercise-usage", { code: "unknown" });
  if (routines === null) traceBlock("exercise-routines", { code: "unknown" });
  const usage: ExerciseUsageModel | null = counts ? { ...counts, routines } : null;

  // The public exercises an own one can be merged into. Only read for an own exercise, and a failure only hides the merge
  let mergeOptions: { id: string; name: string }[] | null = null;
  if (own) {
    const publics = await supabase.from("exercises").select(MERGE_OPTION_COLUMNS).eq("is_public", true).order("slug").limit(EXERCISE_LIBRARY.readLimit);
    const options = publics.error ? null : z.array(mergeOptionRowSchema).safeParse(publics.data ?? []);
    if (publics.error) traceBlock("exercise-merge-options", publics.error);
    else if (options && !options.success) traceBlock("exercise-merge-options", { code: "invalid_shape" });
    // A read that stops at its limit may miss public exercises: no partial list is offered, the merge says it is not available
    const complete = options?.success === true && options.data.length < EXERCISE_LIBRARY.readLimit;
    if (options?.success && !complete) traceBlock("exercise-merge-options", { code: "limit_reached" });
    mergeOptions = options?.success && complete ? buildMergeOptions(options.data, locale, id) : null;
  }

  const byLocale = (code: string) => exercise.exercise_translations.find((entry) => entry.locale === code);
  const detail: ExerciseDetailModel = {
    id,
    name: localizedName(exercise, locale),
    own,
    category: exercise.category,
    equipment: exercise.equipment,
    defaultMeasure: exercise.default_measure,
    defaultLoadRule: exercise.default_load_rule,
    muscles: exercise.primary_muscles,
    nameEs: byLocale("es")?.name ?? null,
    nameEn: byLocale("en")?.name ?? null,
    bar: exercise.bars ? { name: exercise.bars.name, weight: unit ? formatWeight(displayWeight(exercise.bars.weight_kg, unit), unit) : null } : null,
  };
  const t = await getTranslations("Exercises");
  const td = await getTranslations("Exercises.detail");
  const failed = ERRORS.find((code) => code === error);
  const mine = byLocale(locale) ?? byLocale(locale === "es" ? "en" : "es");

  return (
    <Page>
      <div className="flex flex-col gap-2">
        <BackLink href="/app/programs/exercises">{td("back")}</BackLink>
        <PageHeader title={detail.name} intro={mine?.description ?? undefined} />
        <div className="flex flex-wrap items-center gap-3">
          {own ? <OwnChip /> : <span className="inline-flex min-h-7 items-center rounded-full bg-tint px-3 text-sm font-semibold text-navy">{t("public")}</span>}
        </div>
      </div>
      {saved === "1" ? (
        <p role="status" className="flex items-start gap-2 text-base font-medium text-success">
          <CheckIcon className="mt-0.5" />
          {td("saved")}
        </p>
      ) : null}
      {merged === "1" ? (
        <p role="status" className="flex items-start gap-2 text-base font-medium text-success">
          <CheckIcon className="mt-0.5" />
          {td("merged")}
        </p>
      ) : null}
      {failed ? (
        <p role="alert" className="flex items-start gap-2 text-base text-ink">
          <AlertIcon className="mt-0.5 text-danger" />
          {td(`errors.${failed}`)}
        </p>
      ) : null}
      <div className="grid gap-7 sm:gap-8 lg:grid-cols-2 lg:gap-10">
        <div className="flex min-w-0 flex-col gap-7 sm:gap-8 lg:gap-10">
          <FigurePlaceholder />
          <Section id="data" title={td("dataTitle")}>
            <ExerciseFacts detail={detail} />
          </Section>
        </div>
        <div className="flex min-w-0 flex-col gap-7 sm:gap-8 lg:gap-10">
          <Section id="usage" title={td("usageTitle")}>
            <ExerciseUsage usage={usage} id={id} />
          </Section>
          {own ? (
            <Section id="own" title={td("ownTitle")} subtitle={td("ownText")}>
              <OwnActions id={id} usage={usage} mergeOptions={mergeOptions} />
            </Section>
          ) : (
            <p className="text-base text-gray">{td("readOnly")}</p>
          )}
        </div>
      </div>
    </Page>
  );
}
