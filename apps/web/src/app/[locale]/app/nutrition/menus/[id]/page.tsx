import {
  MENU_COLUMNS,
  menuItemReadSchema,
  menuLinesByWeekday,
  menuReadSchema,
  menuStartWindow,
  targetVisibility,
  visibleMenuItemColumns,
} from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { MenuActions } from "@/components/nutrition/menu-actions";
import { toMenuLineView } from "@/components/nutrition/menu-line";
import { MenuLines, type MenuDayView } from "@/components/nutrition/menu-lines";
import { NutritionFooter } from "@/components/nutrition/nutrition-footer";
import { UnreadableState } from "@/components/nutrition/unreadable-state";
import { ProgramStatus } from "@/components/program-status";
import { BackLink } from "@/components/ui/back-link";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { notFound } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import { requireConsent } from "@/lib/consent-gate";
import { menuDatesText } from "@/lib/nutrition-menu-dates";
import { loadNutritionPreferences } from "@/lib/nutrition-preferences";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { todayOf } from "@/lib/nutrition-write";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ locale: string; id: string }> };

// The database keeps at most 600 lines per menu (ADR 0030), so one read holds a whole menu
const MAX_LINES = 600;

/**
 * One menu (issue 212): its lines by weekday and meal with the amount as typed, and the three actions (activate with a start date, finish, remove). Same
 * order of gates as every nutrition page: login redirect, consent, release switch (404), then the preferences, which FAIL CLOSED. The lines are read with the
 * VISIBLE columns only, so a hidden calorie or macro is never selected, never sent and never drawn. An id that is not a menu of the person is a 404 and says
 * nothing about whether it exists. A failed read is an outage, never an empty menu
 */
export default async function NutritionMenuPage({ params }: Props) {
  const { locale, id } = await params;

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
        <UnreadableState retryHref={`/app/nutrition/menus/${id}`} />
        <NutritionFooter />
      </Page>
    );
  }
  if (!z.uuid().safeParse(id).success) notFound();

  const visible = targetVisibility(prefs);
  const [planResult, itemsResult, activeResult, profile] = await Promise.all([
    supabase.from("meal_plans").select(MENU_COLUMNS).eq("id", id).eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("meal_plan_items").select(visibleMenuItemColumns(visible)).eq("meal_plan_id", id).order("position", { ascending: true }).limit(MAX_LINES),
    supabase.from("meal_plans").select("id, name").eq("user_id", auth.user.id).eq("status", "active").limit(1),
    supabase.from("profiles").select("timezone").eq("id", auth.user.id).maybeSingle(),
  ]);
  if (planResult.error || itemsResult.error || activeResult.error || profile.error) throw new Error("nutrition menu unavailable");
  if (planResult.data === null || planResult.data === undefined) notFound();
  const plan = menuReadSchema.safeParse(planResult.data);
  const items = z.array(menuItemReadSchema).safeParse(itemsResult.data ?? []);
  const active = z.array(z.object({ id: z.uuid(), name: z.string() })).safeParse(activeResult.data ?? []);
  if (!plan.success || !items.success || !active.success) throw new Error("nutrition menu unavailable");

  const today = todayOf(profile.data);
  const window = menuStartWindow(today);
  const other = active.data.find((candidate) => candidate.id !== plan.data.id);
  const days: MenuDayView[] = menuLinesByWeekday(items.data).map((day) => ({
    weekday: day.weekday,
    meals: day.meals.map((group) => ({ meal: group.meal, lines: group.lines.map((line) => toMenuLineView(line, visible)) })),
  }));
  const menusT = await getTranslations("Nutrition.menus");
  const dates = menuDatesText((key, values) => menusT(key, values), locale, { startsOn: plan.data.starts_on, endsOn: plan.data.ends_on });

  return (
    <Page>
      <BackLink href="/app/nutrition/menus">{t("menus.back")}</BackLink>
      <PageHeader title={plan.data.name} intro={dates} badge={<ProgramStatus status={plan.data.status}>{t(`menus.status.${plan.data.status}`)}</ProgramStatus>} />
      {plan.data.notes ? <p className="max-w-prose text-base break-words text-ink">{plan.data.notes}</p> : null}
      <MenuActions
        planId={plan.data.id}
        status={plan.data.status}
        startsOn={plan.data.starts_on}
        today={today}
        min={window.min}
        max={window.max}
        otherActiveName={other?.name ?? null}
        hasLines={items.data.length > 0}
      />
      <section aria-labelledby="menu-lines-title" className="flex min-w-0 flex-col gap-4">
        <h2 id="menu-lines-title" className="text-section font-semibold tracking-tight text-ink">
          {t("menus.linesTitle")}
        </h2>
        <MenuLines days={days} />
      </section>
      <NutritionFooter />
    </Page>
  );
}
