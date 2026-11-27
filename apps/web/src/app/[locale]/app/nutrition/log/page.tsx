import {
  dayInLogWindow,
  dayTotals,
  foodReadSchema,
  logReadSchema,
  resolveLogDay,
  menuOfTheDayVisible,
  targetVisibility,
  visibleFoodColumns,
  visibleLogColumns,
  visibleMenuItemColumns,
  waterReadSchema,
  waterTotal,
  WATER_COLUMNS,
} from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { DayPicker } from "@/components/nutrition/day-picker";
import { DayTotalsBlock } from "@/components/nutrition/day-totals";
import { LogBoard } from "@/components/nutrition/log-board";
import { MenuOfTheDayBlock } from "@/components/nutrition/menu-of-the-day";
import type { EntryItem, FoodOption, WaterItem } from "@/components/nutrition/log-types";
import { NutritionFooter } from "@/components/nutrition/nutrition-footer";
import { UnreadableState } from "@/components/nutrition/unreadable-state";
import { FormMessage } from "@/components/ui/field";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { notFound } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import { requireConsent } from "@/lib/consent-gate";
import { formatDay } from "@/lib/format";
import { loadMenuOfTheDay } from "@/lib/nutrition-menus";
import { loadNutritionPreferences } from "@/lib/nutrition-preferences";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { todayOf } from "@/lib/nutrition-write";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ day?: string | string[]; saved?: string; removed?: string; water?: string; removedWater?: string; copied?: string; error?: string }>;
};

// The database keeps at most 100 entries and 50 additions of water per person and day, and 500 own foods (ADR 0030), so one read holds them all
const MAX_ENTRIES = 100;
const MAX_WATER = 50;
const MAX_FOODS = 500;

/**
 * The daily log (screens 5, 9 and 10, issue 210). It follows ADR 0017 and 0029 exactly like the targets: the preferences are read first and FAIL CLOSED,
 * and a hidden value is neither selected nor sent nor drawn, the queries name only the visible columns. With nutrition off nothing is read from the
 * nutrition tables. The day comes from the address (a date, never a nutrition value). A day older than the window of 14 days is read only. The foods
 * for the add sheet are read only for a day that can be added to.
 */
export default async function NutritionLogPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const search = await searchParams;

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
        <UnreadableState retryHref="/app/nutrition/log" />
        <NutritionFooter />
      </Page>
    );
  }

  const visible = targetVisibility(prefs);
  // "Today" is the one of the profile time zone, the same as the database (app.in_check_in_window)
  const profile = await supabase.from("profiles").select("timezone").eq("id", auth.user.id).maybeSingle();
  if (profile.error) throw new Error("nutrition log unavailable");
  const today = todayOf(profile.data);
  const { day, refused } = resolveLogDay(search.day, today);
  const readOnly = !dayInLogWindow(day, today);

  const [entriesResult, waterResult, foodsResult, menuOfDay] = await Promise.all([
    supabase.from("food_logs").select(visibleLogColumns(visible)).eq("user_id", auth.user.id).eq("logged_on", day).order("created_at", { ascending: true }).limit(MAX_ENTRIES),
    // A hidden water is not queried: it never leaves the database (health reviewer decision 2)
    visible.water ? supabase.from("water_logs").select(WATER_COLUMNS).eq("user_id", auth.user.id).eq("logged_on", day).order("created_at", { ascending: true }).limit(MAX_WATER) : Promise.resolve({ data: [], error: null }),
    readOnly ? Promise.resolve({ data: [], error: null }) : supabase.from("foods").select(visibleFoodColumns(visible)).eq("created_by", auth.user.id).order("name", { ascending: true }).limit(MAX_FOODS),
    // The menu of the day is PRESCRIBED data in its own read, apart from the entries. Only the visible value columns are named. Outside the window it is not offered. A failure of this block does not stop the log
    // Read only days and a menu of the day that is hidden entirely (calories and macros both hidden, decision 6) are not queried
    readOnly || !menuOfTheDayVisible(visible) ? Promise.resolve({ state: "none" } as const) : loadMenuOfTheDay(supabase, auth.user.id, day, visibleMenuItemColumns(visible)).catch(() => ({ state: "error" }) as const),
  ]);
  const entryRows = z.array(logReadSchema).safeParse(entriesResult.data);
  const waterRows = z.array(waterReadSchema).safeParse(waterResult.data);
  const foodRows = z.array(foodReadSchema).safeParse(foodsResult.data);
  // A failed read is an outage: the page does not draw a day it could not read, and an empty list would invite the person to enter the day again
  if (entriesResult.error || waterResult.error || foodsResult.error || !entryRows.success || !waterRows.success || !foodRows.success) throw new Error("nutrition log unavailable");

  const entries: EntryItem[] = entryRows.data.map((row) => ({
    id: row.id,
    meal: row.meal,
    name: row.name ?? "",
    enteredValue: row.entered_value ?? null,
    enteredUnit: row.entered_unit ?? null,
    portionLabel: row.portion_label ?? null,
    grams: row.grams ?? null,
    ml: row.ml ?? null,
    hasFood: row.food_id !== null && row.food_id !== undefined,
    // Only what the query asked for is here: a hidden column is absent
    ...(visible.kcal ? { kcal: row.kcal ?? null } : {}),
    ...(visible.macros ? { protein_g: row.protein_g ?? null, carbs_g: row.carbs_g ?? null, fat_g: row.fat_g ?? null } : {}),
  }));
  const water: WaterItem[] = waterRows.data.map((row) => ({ id: row.id, enteredValue: row.entered_value, enteredUnit: row.entered_unit, ml: row.ml }));
  const foods: FoodOption[] = foodRows.data
    .map((row) => ({
      id: row.id,
      name: row.name,
      ...(visible.kcal ? { kcal_per_100g: row.kcal_per_100g ?? null } : {}),
      ...(visible.macros ? { protein_g: row.protein_g ?? null, carbs_g: row.carbs_g ?? null, fat_g: row.fat_g ?? null } : {}),
      portions: row.food_portions.map((portion) => ({ id: portion.id, label: portion.label, grams: portion.grams })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));

  const totals = dayTotals(entries.map((entry) => ({ kcal: entry.kcal, protein_g: entry.protein_g, carbs_g: entry.carbs_g, fat_g: entry.fat_g })));

  const notice = (text: string, role: "status" | "alert" = "status") => (
    <FormMessage tone="neutral" role={role} size="base">
      {text}
    </FormMessage>
  );

  return (
    <LogBoard
      day={day}
      dayLabel={formatDay(day, locale)}
      readOnly={readOnly}
      entries={entries}
      water={water}
      waterTotal={waterTotal(water)}
      foods={foods}
      visible={visible}
      notices={
        <>
          {search.saved === "1" ? notice(t("log.savedEntry")) : null}
          {search.water === "1" && visible.water ? notice(t("log.savedWater")) : null}
          {search.removed === "1" ? notice(t("log.removedEntry")) : null}
          {search.copied === "1" ? notice(t("log.copiedEntry")) : null}
          {search.removedWater === "1" && visible.water ? notice(t("log.removedWater")) : null}
          {search.error === "remove" ? notice(t("errors.remove_failed"), "alert") : null}
        </>
      }
      picker={<DayPicker day={day} today={today} refused={refused} />}
      totals={<DayTotalsBlock totals={totals} visible={visible} />}
      menu={<MenuOfTheDayBlock menu={menuOfDay} day={day} visible={visible} />}
    />
  );
}
