import { MEALS } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { Card } from "@/components/ui/card";
import { InfoIcon } from "@/components/ui/icons";
import { Section } from "@/components/ui/section";
import { TextLink } from "@/components/ui/text-link";
import { formatDay } from "@/lib/format";
import type { MenuOfTheDay } from "@/lib/nutrition-menus";
import { MenuLineText, toMenuLineView } from "./menu-line";

/**
 * The small block of Today (issue 212): the menu of today as plain lines, and a link to the log. It is drawn ONLY when nutrition is on and a menu is active
 * (the page decides; with nutrition off it is never rendered and nothing is read). It is prescribed data and it counts nothing: no number of lines, no
 * "left to eat", no bar, no percentage and no sign of what was logged. It never reads the log. The lines come WITHOUT any calorie or macro value (the query
 * does not name them), so it cannot show a hidden number. A failed read says so in words, it never turns into an empty block
 */
export function TodayMenuBlock({ menu, day }: { menu: MenuOfTheDay; day: string }) {
  const t = useTranslations("Nutrition.today");
  const d = useTranslations("Nutrition.menuDay");
  const meals = useTranslations("Nutrition.meals");
  const n = useTranslations("Nutrition");
  const locale = useLocale();
  if (menu.state === "none") return null;

  return (
    <Section id="today-menu" title={t("title")} subtitle={menu.state === "error" ? undefined : d("from", { name: menu.name })} link={{ href: `/app/nutrition/log?day=${day}`, label: t("openLog") }}>
      <Card level="secondary">
        {menu.state === "error" ? (
          <div className="flex flex-col items-start gap-1 text-ink">
            <p className="flex items-start gap-2 text-base">
              <InfoIcon className="mt-0.5 shrink-0" />
              <span>{d("error")}</span>
            </p>
            <TextLink href="/app">{n("retry")}</TextLink>
          </div>
        ) : menu.state === "later" ? (
          <p className="text-base text-ink">{d("startsLater", { date: formatDay(menu.startsOn, locale) })}</p>
        ) : menu.groups.length === 0 ? (
          <p className="text-base text-gray">{d("empty")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-gray/25">
            {MEALS.map((meal) => {
              const group = menu.groups.find((candidate) => candidate.meal === meal);
              if (!group) return null;
              return (
                <li key={meal} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                  <h3 className="text-sm font-semibold text-gray">{meals(meal)}</h3>
                  <ul aria-label={d("listAria", { meal: meals(meal) })} className="flex flex-col gap-3">
                    {group.lines.map((item) => (
                      <li key={item.id}>
                        <MenuLineText line={toMenuLineView(item, { kcal: false, macros: false })} />
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </Section>
  );
}
