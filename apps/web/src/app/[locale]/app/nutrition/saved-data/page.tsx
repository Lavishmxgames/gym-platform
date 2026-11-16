import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { deleteFoodAction } from "@/app/actions/nutrition-foods";
import { deleteLogEntryAction, deleteWaterAction } from "@/app/actions/nutrition-log";
import { removeSavedMenuAction } from "@/app/actions/nutrition-menus";
import { deleteTargetAction } from "@/app/actions/nutrition-targets";
import { SavedDataList, type SavedRow } from "@/components/nutrition/saved-data-list";
import { UnreadableState } from "@/components/nutrition/unreadable-state";
import { FormMessage } from "@/components/ui/field";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { TextLink } from "@/components/ui/text-link";
import { notFound } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import { requireConsent } from "@/lib/consent-gate";
import { formatDay, weekdayName } from "@/lib/format";
import { menuDatesText } from "@/lib/nutrition-menu-dates";
import { loadNutritionPreferences } from "@/lib/nutrition-preferences";
import { NUTRITION_HOME_HREF } from "@/lib/nutrition-sections";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ removed?: string; error?: string }>;
};

// Each list shows the most recent rows only. The caps of the database (20 menus, 500 foods, 100 entries a day) are above what one screen should draw
const LIMIT = 100;

const menuRow = z.object({ id: z.uuid(), name: z.string(), status: z.enum(["draft", "active", "finished"]), starts_on: z.string().nullable(), ends_on: z.string().nullable() });
const foodRow = z.object({ id: z.uuid(), name: z.string() });
const logRow = z.object({ id: z.uuid(), name: z.string().nullable(), logged_on: z.string() });
const waterRow = z.object({ id: z.uuid(), logged_on: z.string() });
const targetRow = z.object({ id: z.uuid(), valid_from: z.string(), weekday: z.number().int().min(1).max(7).nullable() });

type Section = {
  id: string;
  title: string;
  rows: SavedRow[] | null;
  action: (formData: FormData) => void | Promise<void>;
  field: string;
  question: string;
  full: boolean;
};

/**
 * The saved data of a person who turned nutrition OFF (issue 226, ADR 0030 addendum): the way to delete what was saved, because the data can be
 * deleted on request. It is NOT a nutrition screen: it lists names and dates and a delete with a second step, never a value, a total or a link
 * that adds or edits. The columns are named one by one, so a calorie, a macro, a quantity or a note is never read, whatever the hide preferences
 * are. Order of the checks like the other pages: the login, the consent, the release switch (404, nothing is read), then the preferences. With
 * nutrition ON the person has the real screens, so it goes to the first section. An unreadable preference shows the safe state and reads nothing
 * else. A list that fails to read says so: it never draws an empty list that looks like "nothing saved"
 */
export default async function NutritionSavedDataPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { removed, error } = await searchParams;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);
  if (!nutritionFeatureEnabled()) notFound();

  const prefs = await loadNutritionPreferences();
  if (prefs.status === "on") {
    redirect({ href: NUTRITION_HOME_HREF, locale });
    return null;
  }
  const t = await getTranslations("Nutrition");
  const s = await getTranslations("Nutrition.savedData");
  if (prefs.status === "error") {
    return (
      <Page>
        <PageHeader title={s("title")} />
        <UnreadableState retryHref="/app/nutrition/saved-data" />
      </Page>
    );
  }

  const userId = auth.user.id;
  const [menusRead, foodsRead, logRead, waterRead, targetsRead] = await Promise.all([
    supabase.from("meal_plans").select("id, name, status, starts_on, ends_on").eq("user_id", userId).order("created_at", { ascending: false }).order("id", { ascending: true }).limit(LIMIT + 1),
    supabase.from("foods").select("id, name").eq("created_by", userId).order("name", { ascending: true }).order("id", { ascending: true }).limit(LIMIT + 1),
    supabase.from("food_logs").select("id, name, logged_on").eq("user_id", userId).order("logged_on", { ascending: false }).order("id", { ascending: true }).limit(LIMIT + 1),
    supabase.from("water_logs").select("id, logged_on").eq("user_id", userId).order("logged_on", { ascending: false }).order("id", { ascending: true }).limit(LIMIT + 1),
    supabase.from("nutrition_targets").select("id, valid_from, weekday").eq("user_id", userId).order("valid_from", { ascending: false }).order("id", { ascending: true }).limit(LIMIT + 1),
  ]);

  const parse = <T extends z.ZodType>(read: { data: unknown; error: unknown }, schema: T): z.infer<T>[] | null => {
    if (read.error) return null;
    const parsed = z.array(schema).safeParse(read.data ?? []);
    return parsed.success ? parsed.data : null;
  };
  // One row more than the cap is read, only to know whether there are more: the list shows the cap
  const rowsOf = <T,>(rows: T[] | null, make: (row: T) => SavedRow): SavedRow[] | null => (rows ? rows.slice(0, LIMIT).map(make) : null);
  const menus = parse(menusRead, menuRow);
  const foods = parse(foodsRead, foodRow);
  const logs = parse(logRead, logRow);
  const waters = parse(waterRead, waterRow);
  const targets = parse(targetsRead, targetRow);

  const menuT = await getTranslations("Nutrition.menus");
  const sections: Section[] = [
    {
      id: "menus",
      title: s("menusTitle"),
      rows: rowsOf(menus, (menu) => ({
          id: menu.id,
          title: menu.name,
          detail: [menuT(`status.${menu.status}`), menuDatesText((key, values) => menuT(key, values), locale, { startsOn: menu.starts_on, endsOn: menu.ends_on })].filter(Boolean).join(" · "),
          label: s("menuAria", { name: menu.name }),
        })),
      action: removeSavedMenuAction,
      field: "planId",
      question: s("menuQuestion"),
      full: (menus?.length ?? 0) > LIMIT,
    },
    {
      id: "foods",
      title: s("foodsTitle"),
      rows: rowsOf(foods, (food) => ({ id: food.id, title: food.name, detail: null, label: s("foodAria", { name: food.name }) })),
      action: deleteFoodAction,
      field: "foodId",
      question: s("foodQuestion"),
      full: (foods?.length ?? 0) > LIMIT,
    },
    {
      id: "log",
      title: s("logTitle"),
      rows: rowsOf(logs, (entry) => {
          const date = formatDay(entry.logged_on, locale);
          const name = entry.name ?? "";
          return { id: entry.id, title: name, detail: date, label: s("entryAria", { name, date }) };
        }),
      action: deleteLogEntryAction,
      field: "entryId",
      question: s("entryQuestion"),
      full: (logs?.length ?? 0) > LIMIT,
    },
    {
      id: "water",
      title: s("waterTitle"),
      rows: rowsOf(waters, (water) => {
          const date = formatDay(water.logged_on, locale);
          return { id: water.id, title: s("waterItem"), detail: date, label: s("waterAria", { date }) };
        }),
      action: deleteWaterAction,
      field: "waterId",
      question: s("waterQuestion"),
      full: (waters?.length ?? 0) > LIMIT,
    },
    {
      id: "targets",
      title: s("targetsTitle"),
      rows: rowsOf(targets, (target) => {
          const date = formatDay(target.valid_from, locale);
          const title = target.weekday === null ? s("targetItem", { date }) : s("targetWeekdayItem", { weekday: weekdayName(target.weekday, locale), date });
          return { id: target.id, title, detail: null, label: s("targetAria", { name: title }) };
        }),
      action: deleteTargetAction,
      field: "targetId",
      question: s("targetQuestion"),
      full: (targets?.length ?? 0) > LIMIT,
    },
  ];

  return (
    <Page>
      <PageHeader title={s("title")} intro={s("intro")} />
      {removed === "1" ? (
        <FormMessage tone="neutral" role="status" size="base">
          {s("removedNotice")}
        </FormMessage>
      ) : null}
      {error === "remove" ? (
        <FormMessage tone="neutral" role="alert" size="base">
          {s("removeFailed")}
        </FormMessage>
      ) : null}
      {sections.map((section) => (
        <section key={section.id} aria-labelledby={`saved-${section.id}-title`} className="flex min-w-0 flex-col gap-3">
          <h2 id={`saved-${section.id}-title`} className="text-xl font-bold tracking-tight text-ink">
            {section.title}
          </h2>
          {section.rows === null ? (
            <div className="flex flex-col items-start gap-1 text-ink">
              <p className="text-base">{s("loadError")}</p>
              <TextLink href="/app/nutrition/saved-data">{t("retry")}</TextLink>
            </div>
          ) : section.rows.length === 0 ? (
            <p className="text-base text-gray">{s("empty")}</p>
          ) : (
            <>
              <SavedDataList listLabel={section.title} rows={section.rows} action={section.action} field={section.field} question={section.question} />
              {section.full ? <p className="text-sm text-gray">{s("newestOnly")}</p> : null}
            </>
          )}
        </section>
      ))}
      <div>
        <TextLink href="/app/account#nutrition">{s("back")}</TextLink>
      </div>
    </Page>
  );
}
