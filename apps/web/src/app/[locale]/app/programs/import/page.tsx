import { currentMaxes, profileRowSchema, type WeightUnit } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { ProgramImport } from "@/components/program-import";
import { Button } from "@/components/ui/button";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { redirect } from "@/i18n/navigation";
import { CATALOG_COLUMNS, CATALOG_LIMIT, toCatalog } from "@/lib/import-catalog";
import { MAX_COLUMNS, MAX_WINDOW, correctionRows, maxRowSchema, mergeMaxRows } from "@/lib/maxes-data";
import { requireConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";
import { parseRows } from "@/lib/workout-data";

type Props = { params: Promise<{ locale: string }> };

/**
 * Import a routine from a file as a draft program (issue 140, ADR 0016). Everything read here is limited to the own rows: the
 * library the person can see, their current maxes and their unit. The file itself is read in the browser and is only sent to the
 * server, which reads it again, when the person confirms.
 */
export default async function ImportProgramPage({ params }: Props) {
  const { locale } = await params;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);

  const [libraryResult, maxesResult, correctionsResult, profileResult] = await Promise.all([
    supabase.from("exercises").select(CATALOG_COLUMNS).order("slug").limit(CATALOG_LIMIT),
    supabase
      .from("one_rep_maxes")
      .select(MAX_COLUMNS)
      .eq("user_id", auth.user.id)
      .order("measured_on", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(MAX_WINDOW),
    correctionRows(supabase, auth.user.id),
    supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone").eq("id", auth.user.id).maybeSingle(),
  ]);
  // A failed query is an outage: an empty library would offer to create every exercise again
  for (const result of [libraryResult, maxesResult, correctionsResult, profileResult]) {
    if (result.error) throw new Error("import unavailable");
  }

  const catalog = toCatalog(libraryResult.data, auth.user.id);
  const maxes = currentMaxes(mergeMaxRows(parseRows(maxRowSchema, maxesResult.data), parseRows(maxRowSchema, correctionsResult.data)));
  const maxKgByExercise: Record<string, number> = {};
  for (const [exerciseId, max] of maxes) maxKgByExercise[exerciseId] = max.value_kg;
  const profile = profileRowSchema.safeParse(profileResult.data);
  // Fails closed: a profile that cannot be read as a profile has no known unit, so no load is shown, never kilograms
  const unit: WeightUnit | null = profile.success ? profile.data.weight_unit : null;

  const t = await getTranslations("Programs.import");

  return (
    <Page>
      <PageHeader eyebrow={t("eyebrow")} title={t("title")} intro={t("intro")} />
      <ProgramImport catalog={catalog} maxKgByExercise={maxKgByExercise} unit={unit} catalogComplete={catalog.length < CATALOG_LIMIT} />
      <div>
        <Button href="/app/programs" variant="secondary">
          {t("back")}
        </Button>
      </div>
    </Page>
  );
}
