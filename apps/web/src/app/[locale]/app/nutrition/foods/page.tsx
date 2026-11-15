import { foodReadSchema, targetVisibility, visibleFoodColumns } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { FoodList } from "@/components/nutrition/food-list";
import type { FoodOption } from "@/components/nutrition/log-types";
import { NutritionFooter } from "@/components/nutrition/nutrition-footer";
import { NutritionSectionNav } from "@/components/nutrition/section-nav";
import { UnreadableState } from "@/components/nutrition/unreadable-state";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { notFound } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import { requireConsent } from "@/lib/consent-gate";
import { loadNutritionPreferences } from "@/lib/nutrition-preferences";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ saved?: string; removed?: string; error?: string }>;
};

// The database keeps at most 500 own foods per person (ADR 0030), so one read holds them all
const MAX_FOODS = 500;

/**
 * My foods (screen 7a, issue 210): the own foods of the person with their values per 100 g and their portions, in alphabetical order. The preferences
 * are read first and FAIL CLOSED, and a hidden per 100 g value is neither selected nor sent nor drawn. There is no external database and no search:
 * the list has a filter by name that runs in the browser. With nutrition off nothing is read from a nutrition table.
 */
export default async function NutritionFoodsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { saved, removed, error } = await searchParams;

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
        <UnreadableState retryHref="/app/nutrition/foods" />
        <NutritionFooter />
      </Page>
    );
  }

  const visible = targetVisibility(prefs);
  const result = await supabase.from("foods").select(visibleFoodColumns(visible)).eq("created_by", auth.user.id).order("name", { ascending: true }).limit(MAX_FOODS);
  const rows = z.array(foodReadSchema).safeParse(result.data);
  // A failed read is an outage: an empty list would invite the person to create the foods again
  if (result.error || !rows.success) throw new Error("nutrition foods unavailable");

  const foods: FoodOption[] = rows.data
    .map((row) => ({
      id: row.id,
      name: row.name,
      ...(visible.kcal ? { kcal_per_100g: row.kcal_per_100g ?? null } : {}),
      ...(visible.macros ? { protein_g: row.protein_g ?? null, carbs_g: row.carbs_g ?? null, fat_g: row.fat_g ?? null } : {}),
      portions: row.food_portions.map((portion) => ({ id: portion.id, label: portion.label, grams: portion.grams })).sort((a, b) => a.label.localeCompare(b.label, locale)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));

  const notice = (text: string, role: "status" | "alert" = "status") => (
    <FormMessage tone="neutral" role={role} size="base">
      {text}
    </FormMessage>
  );

  return (
    <Page>
      <PageHeader title={t("title")} intro={t("foods.intro")} action={<Button href="/app/nutrition/foods/new">{t("foods.newFood")}</Button>} />
      <NutritionSectionNav current="foods" />
      {saved === "1" ? notice(t("foods.saved")) : null}
      {removed === "1" ? notice(t("foods.removed")) : null}
      {error === "remove" ? notice(t("errors.remove_failed"), "alert") : null}
      <section aria-labelledby="foods-title" className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <h2 id="foods-title" className="text-xl font-bold tracking-tight text-ink">
            {t("foods.listTitle")}
          </h2>
          <p className="max-w-prose text-sm text-gray">{t("foods.help")}</p>
        </div>
        <FoodList foods={foods} visible={visible} />
      </section>
      <NutritionFooter />
    </Page>
  );
}
