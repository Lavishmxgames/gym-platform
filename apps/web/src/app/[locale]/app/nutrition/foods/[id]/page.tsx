import { foodReadSchema, targetVisibility, visibleFoodColumns } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { FoodForm } from "@/components/nutrition/food-form";
import type { FoodOption } from "@/components/nutrition/log-types";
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

type Props = { params: Promise<{ locale: string; id: string }> };

/**
 * The form to edit one own food (screen 7b, issue 210). A path that is not an id is a 404 after the login redirect and the consent gate and BEFORE any nutrition table is touched. Only the visible per 100 g
 * columns are selected, so a hidden value is neither read nor sent to the form. A food that is not the person's is not found (the query asks for the
 * creator and row level security agrees).
 */
export default async function EditFoodPage({ params }: Props) {
  const { locale, id } = await params;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);
  if (!nutritionFeatureEnabled()) notFound();
  // The malformed id is a 404, but only after the login redirect and the consent gate: a signed out request is sent to log in, never told which paths exist
  if (!z.uuid().safeParse(id).success) notFound();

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
        <UnreadableState retryHref={`/app/nutrition/foods/${id}`} />
        <NutritionFooter />
      </Page>
    );
  }

  const visible = targetVisibility(prefs);
  const result = await supabase.from("foods").select(visibleFoodColumns(visible)).eq("id", id).eq("created_by", auth.user.id).maybeSingle();
  if (result.error) throw new Error("nutrition foods unavailable");
  if (result.data === null || result.data === undefined) notFound();
  const row = foodReadSchema.safeParse(result.data);
  if (!row.success) throw new Error("nutrition foods unavailable");

  const food: FoodOption = {
    id: row.data.id,
    name: row.data.name,
    ...(visible.kcal ? { kcal_per_100g: row.data.kcal_per_100g ?? null } : {}),
    ...(visible.macros ? { protein_g: row.data.protein_g ?? null, carbs_g: row.data.carbs_g ?? null, fat_g: row.data.fat_g ?? null } : {}),
    portions: row.data.food_portions.map((portion) => ({ id: portion.id, label: portion.label, grams: portion.grams })).sort((a, b) => a.label.localeCompare(b.label, locale)),
  };

  return (
    <Page>
      <PageHeader title={t("foods.formEdit")} />
      <TextLink href="/app/nutrition/foods" className="self-start">
        {t("foods.backToList")}
      </TextLink>
      <FoodForm food={food} visible={visible} />
      <NutritionFooter />
    </Page>
  );
}
