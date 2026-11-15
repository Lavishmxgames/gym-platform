import { dayInTimeZone, isValidTimeZone, shiftDay, TARGET_MAX_DAYS_AHEAD } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { NutritionImport } from "@/components/nutrition/import-form";
import { NutritionFooter } from "@/components/nutrition/nutrition-footer";
import { UnreadableState } from "@/components/nutrition/unreadable-state";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { TextLink } from "@/components/ui/text-link";
import { notFound } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import { requireConsent } from "@/lib/consent-gate";
import { loadNutritionPreferences } from "@/lib/nutrition-preferences";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ locale: string }> };

/**
 * Import targets and a menu from a file (issue 211, ADR 0030). The page reads NOTHING from a nutrition table: the preferences first (they fail closed),
 * and the time zone of the profile for the date of the targets step. The file is read in the browser as text, checked on the server when the person asks
 * and never stored. With the release switch off the page is a 404, with nutrition off it goes to the welcome screen.
 */
export default async function NutritionImportPage({ params }: Props) {
  const { locale } = await params;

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
        <UnreadableState retryHref="/app/nutrition/import" />
        <NutritionFooter />
      </Page>
    );
  }

  // "Today" is the one of the profile time zone, the same as the database (app.profile_today)
  const profile = await supabase.from("profiles").select("timezone").eq("id", auth.user.id).maybeSingle();
  if (profile.error) throw new Error("nutrition import unavailable");
  const today = dayInTimeZone(typeof profile.data?.timezone === "string" && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC");

  return (
    <Page>
      <PageHeader title={t("import.title")} intro={t("import.intro")} />
      <NutritionImport today={today} lastDay={shiftDay(today, TARGET_MAX_DAYS_AHEAD)} />
      <div>
        <TextLink href="/app/nutrition/targets">{t("import.backToTargets")}</TextLink>
      </div>
      <NutritionFooter />
    </Page>
  );
}
