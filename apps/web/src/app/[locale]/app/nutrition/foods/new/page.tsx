import { targetVisibility } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { FoodForm } from "@/components/nutrition/food-form";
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

/** The form of a new own food (screen 7b, issue 210). It reads no nutrition table, only the preferences, which fail closed: a hidden value has no field */
export default async function NewFoodPage({ params }: Props) {
  const { locale } = await params;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);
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
        <UnreadableState retryHref="/app/nutrition/foods/new" />
        <NutritionFooter />
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader title={t("foods.formNew")} />
      <TextLink href="/app/nutrition/foods" className="self-start">
        {t("foods.backToList")}
      </TextLink>
      <FoodForm visible={targetVisibility(prefs)} />
      <NutritionFooter />
    </Page>
  );
}
