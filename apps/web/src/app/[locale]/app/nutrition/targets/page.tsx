import { dayInTimeZone, groupTargets, isValidTimeZone, shiftDay, TARGET_MAX_DAYS_AHEAD, targetRowSchema, targetVisibility, visibleTargetColumns } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { NutritionFooter } from "@/components/nutrition/nutrition-footer";
import { NutritionSectionNav } from "@/components/nutrition/section-nav";
import { TargetList } from "@/components/nutrition/target-list";
import { TargetsForm } from "@/components/nutrition/targets-form";
import { UnreadableState } from "@/components/nutrition/unreadable-state";
import { FormMessage } from "@/components/ui/field";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { TextLink } from "@/components/ui/text-link";
import { notFound } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import { requireConsent } from "@/lib/consent-gate";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { loadNutritionPreferences } from "@/lib/nutrition-preferences";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ activated?: string; saved?: string; removed?: string; error?: string }>;
};

// The database keeps at most 500 target rows per person (ADR 0030), so one read holds them all
const MAX_ROWS = 500;

/**
 * The targets of nutrition (s4, issue 209): the form of a new group and the saved groups. They are numbers of reference typed by the person,
 * with no bar, no percentage and no comparison. It follows ADR 0017: the preferences are read first and FAIL CLOSED, and a hidden value is
 * neither selected nor sent nor drawn, the query names only the visible columns. With nutrition off nothing is read from the nutrition tables.
 */
export default async function NutritionTargetsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { activated, saved, removed, error } = await searchParams;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);
  // The release switch of the whole feature (ADR 0029 addendum): off is a 404, and nothing below runs
  if (!nutritionFeatureEnabled()) notFound();

  const prefs = await loadNutritionPreferences();
  if (prefs.status === "off") {
    redirect({ href: "/app/nutrition", locale });
    return null;
  }
  const t = await getTranslations("Nutrition");
  if (prefs.status === "error") {
    return (
      <Page>
        <PageHeader title={t("title")} />
        <UnreadableState retryHref="/app/nutrition/targets" />
        <NutritionFooter />
      </Page>
    );
  }

  const visible = targetVisibility(prefs);
  // "Today" is the one of the profile time zone, the same as the database (app.profile_today)
  const profile = await supabase.from("profiles").select("timezone").eq("id", auth.user.id).maybeSingle();
  if (profile.error) throw new Error("nutrition targets unavailable");
  const today = dayInTimeZone(typeof profile.data?.timezone === "string" && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC");

  const result = await supabase.from("nutrition_targets").select(visibleTargetColumns(visible)).eq("user_id", auth.user.id).order("valid_from", { ascending: false }).limit(MAX_ROWS);
  const rows = z.array(targetRowSchema).safeParse(result.data);
  // A failed read is an outage: the page does not draw a list it could not read
  if (result.error || !rows.success) throw new Error("nutrition targets unavailable");

  return (
    <Page>
      <PageHeader title={t("title")} intro={t("targetsIntro")} />
      <NutritionSectionNav current="targets" />
      {activated === "1" ? (
        <FormMessage tone="neutral" role="status" size="base">
          {t("activated")}
        </FormMessage>
      ) : null}
      {saved === "1" ? (
        <FormMessage tone="neutral" role="status" size="base">
          {t("saved")}
        </FormMessage>
      ) : null}
      {removed === "1" ? (
        <FormMessage tone="neutral" role="status" size="base">
          {t("removed")}
        </FormMessage>
      ) : null}
      {error === "delete" ? (
        <FormMessage tone="neutral" role="alert" size="base">
          {t("errors.remove_failed")}
        </FormMessage>
      ) : null}

      <div>
        <TextLink href="/app/nutrition/import">{t("import.importLink")}</TextLink>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <TargetsForm today={today} lastDay={shiftDay(today, TARGET_MAX_DAYS_AHEAD)} visible={visible} />
        <section aria-labelledby="nutrition-saved-title" className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-2">
            <h2 id="nutrition-saved-title" className="text-xl font-bold tracking-tight text-ink">
              {t("savedTitle")}
            </h2>
            <p className="text-sm text-gray">{t("savedHelp")}</p>
          </div>
          <TargetList groups={groupTargets(rows.data)} today={today} visible={visible} />
        </section>
      </div>

      <NutritionFooter />
    </Page>
  );
}
