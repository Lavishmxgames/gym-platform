import { MEALS, type TargetVisibility } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { InfoIcon } from "@/components/ui/icons";
import { Panel, panelTitleClass } from "@/components/ui/panel";
import { formatDay } from "@/lib/format";
import type { MenuOfTheDay } from "@/lib/nutrition-menus";
import { CopyToLogButton } from "./copy-to-log";
import { MenuLineText, toMenuLineView } from "./menu-line";

/**
 * The menu of the day beside the log (issue 212): a READ ONLY region of what the active menu prescribes for this weekday (a weekday line replaces the every
 * day lines of the same meal only, ADR 0030). It is PRESCRIBED data and sits apart from the entries of the log: a different region, a different heading,
 * a different list, never merged. The only bridge is the button on each line, which adds a NEW entry to the log and leaves the menu as it was. It draws
 * no total, no count, no "left to eat", no bar and no comparison with the log or with a target. The numbers of a line are the visible ones only
 */
export function MenuOfTheDayBlock({ menu, day, visible }: { menu: MenuOfTheDay; day: string; visible: Pick<TargetVisibility, "kcal" | "macros"> }) {
  const t = useTranslations("Nutrition.menuDay");
  const n = useTranslations("Nutrition");
  const meals = useTranslations("Nutrition.meals");
  const locale = useLocale();
  if (menu.state === "none") return null;
  const titleId = "menu-day-title";

  if (menu.state === "error") {
    return (
      <Panel tone="tint" aria-labelledby={titleId} role="status">
        <h2 id={titleId} className={`${panelTitleClass} flex items-start gap-3`}>
          <InfoIcon className="mt-1 shrink-0" />
          {t("title")}
        </h2>
        <p className="text-base text-ink">{t("error")}</p>
        <Button href={`/app/nutrition/log?day=${day}`} variant="secondary" className="self-start">
          {n("retry")}
        </Button>
      </Panel>
    );
  }

  return (
    <Panel aria-labelledby={titleId} className="gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={titleId} className={panelTitleClass}>
          {t("title")}
        </h2>
        <p className="text-sm break-words text-gray">{t("from", { name: menu.name })}</p>
      </div>
      {menu.state === "later" ? (
        <p className="text-base text-ink">{t("startsLater", { date: formatDay(menu.startsOn, locale) })}</p>
      ) : menu.groups.length === 0 ? (
        <p className="text-base text-gray">{t("empty")}</p>
      ) : (
        <>
          <p className="text-sm text-gray">{t("intro")}</p>
          {MEALS.map((meal) => {
            const group = menu.groups.find((candidate) => candidate.meal === meal);
            if (!group) return null;
            const mealName = meals(meal);
            return (
              <section key={meal} aria-labelledby={`menu-day-${meal}`} className="flex min-w-0 flex-col">
                <h3 id={`menu-day-${meal}`} className="border-b border-gray/25 pb-1 text-lg font-semibold text-ink">
                  {mealName}
                </h3>
                <ul aria-label={t("listAria", { meal: mealName })} className="flex flex-col">
                  {group.lines.map((item) => {
                    const line = toMenuLineView(item, visible);
                    return (
                      <li key={line.id} className="flex flex-col gap-3 border-b border-gray/25 py-4">
                        <MenuLineText line={line} />
                        <CopyToLogButton lineId={line.id} day={day} name={line.name} />
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </>
      )}
    </Panel>
  );
}
