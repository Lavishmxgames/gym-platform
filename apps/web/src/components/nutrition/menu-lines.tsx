import type { Meal } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { weekdayName } from "@/lib/format";
import { MenuLineText, type MenuLineView } from "./menu-line";

export type MenuDayView = { weekday: number | null; meals: { meal: Meal; lines: MenuLineView[] }[] };

/**
 * The lines of ONE menu, as written: first the lines of every day, then Monday to Sunday, each day by meal and each meal in its order. The amount is
 * shown as typed. It is a read only list of PRESCRIBED data: no total, no count and no comparison with the log or with a target. The numbers of a line
 * are the visible ones only. A short note says that a weekday line replaces the every day lines of the same meal (ADR 0030), only when both kinds exist
 */
export function MenuLines({ days }: { days: MenuDayView[] }) {
  const t = useTranslations("Nutrition.menus");
  const meals = useTranslations("Nutrition.meals");
  const locale = useLocale();
  if (days.length === 0) return <p className="text-base text-gray">{t("noLines")}</p>;
  const mixed = days.some((day) => day.weekday === null) && days.some((day) => day.weekday !== null);
  return (
    <div className="flex flex-col gap-8">
      {mixed ? <p className="max-w-prose text-sm text-gray">{t("weekdayRule")}</p> : null}
      {days.map((day) => {
        const dayName = day.weekday === null ? t("everyDay") : weekdayName(day.weekday, locale);
        const headingId = `menu-day-${day.weekday ?? "all"}`;
        return (
          <section key={day.weekday ?? "all"} aria-labelledby={headingId} className="flex min-w-0 flex-col gap-4">
            <h3 id={headingId} className="text-xl font-bold tracking-tight text-ink first-letter:uppercase">
              {dayName}
            </h3>
            {day.meals.map(({ meal, lines }) => (
              <div key={meal} className="flex min-w-0 flex-col">
                <h4 className="border-b border-gray/25 pb-1 text-lg font-semibold text-ink">{meals(meal)}</h4>
                <ul aria-label={t("lineAria", { day: dayName, meal: meals(meal) })} className="flex flex-col">
                  {lines.map((line) => (
                    <li key={line.id} className="border-b border-gray/25 py-4">
                      <MenuLineText line={line} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
