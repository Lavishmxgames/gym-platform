import { getTranslations } from "next-intl/server";
import { NutritionWelcome } from "@/components/nutrition/welcome";
import { UnreadableState } from "@/components/nutrition/unreadable-state";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { notFound } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import { requireConsent } from "@/lib/consent-gate";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { NUTRITION_HOME_HREF } from "@/lib/nutrition-sections";
import { loadNutritionPreferences } from "@/lib/nutrition-preferences";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ locale: string }> };

/**
 * The entrance of nutrition (issues 209 and 61, ADR 0029). With nutrition off it is the welcome screen, reached only from My account, and it
 * reads nothing from the nutrition tables. With nutrition on it goes to the first section. If the preferences cannot be read it shows the safe
 * state and nothing else: no calories, no macros, no query of a nutrition table (fail closed, ADR 0030).
 */
export default async function NutritionPage({ params }: Props) {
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
  if (prefs.status === "on") {
    redirect({ href: NUTRITION_HOME_HREF, locale });
    return null;
  }
  if (prefs.status === "error") {
    const t = await getTranslations("Nutrition");
    return (
      <Page>
        <PageHeader title={t("title")} />
        <UnreadableState retryHref="/app/nutrition" />
      </Page>
    );
  }
  return <NutritionWelcome />;
}
