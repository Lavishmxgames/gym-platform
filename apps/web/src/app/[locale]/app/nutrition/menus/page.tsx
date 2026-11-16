import { MENU_COLUMNS, menuReadSchema } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { MenuList } from "@/components/nutrition/menu-list";
import { NutritionFooter } from "@/components/nutrition/nutrition-footer";
import { NutritionSectionNav } from "@/components/nutrition/section-nav";
import { UnreadableState } from "@/components/nutrition/unreadable-state";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { TextLink } from "@/components/ui/text-link";
import { notFound } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import { requireConsent } from "@/lib/consent-gate";
import { loadNutritionPreferences } from "@/lib/nutrition-preferences";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ removed?: string }>;
};

// The database keeps at most 20 menus per person (ADR 0030), so one read holds them all
const MAX_MENUS = 20;

/**
 * The saved menus (issue 212): drafts, the active menu and the finished ones, each with a word and an icon for its state. It follows ADR 0029 and 0030
 * like the other nutrition pages: the consent comes right after the login redirect, the release switch is a 404 before anything is read, the preferences are
 * read first and FAIL CLOSED, and with nutrition off nothing is read from a nutrition table. The list holds names, states and dates only. It reads no food
 * value, so there is nothing to hide here. A failed read is an outage, never an empty list that would invite the person to import the menu again
 */
export default async function NutritionMenusPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { removed } = await searchParams;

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
        <UnreadableState retryHref="/app/nutrition/menus" />
        <NutritionFooter />
      </Page>
    );
  }

  const result = await supabase.from("meal_plans").select(MENU_COLUMNS).eq("user_id", auth.user.id).order("created_at", { ascending: false }).limit(MAX_MENUS);
  const rows = z.array(menuReadSchema).safeParse(result.data ?? []);
  const failed = Boolean(result.error) || !rows.success;
  const menus = rows.success ? rows.data : [];

  return (
    <Page>
      <PageHeader
        title={t("title")}
        intro={t("menus.intro")}
        action={
          <Button href="/app/nutrition/import" variant="secondary">
            {t("menus.importLink")}
          </Button>
        }
      />
      <NutritionSectionNav current="menus" />
      {removed === "1" ? (
        <FormMessage tone="neutral" role="status" size="base">
          {t("menus.removedNotice")}
        </FormMessage>
      ) : null}
      <h2 className="text-xl font-bold tracking-tight text-ink">{t("menus.title")}</h2>
      {failed ? (
        <div className="flex flex-col items-start gap-1 text-ink">
          <p className="text-base">{t("menus.loadError")}</p>
          <TextLink href="/app/nutrition/menus">{t("retry")}</TextLink>
        </div>
      ) : menus.length === 0 ? (
        <p className="max-w-prose text-base text-gray">{t("menus.empty")}</p>
      ) : (
        <MenuList menus={menus.map((menu) => ({ id: menu.id, name: menu.name, status: menu.status, startsOn: menu.starts_on, endsOn: menu.ends_on }))} />
      )}
      <NutritionFooter />
    </Page>
  );
}
