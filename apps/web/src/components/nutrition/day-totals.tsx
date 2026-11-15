import type { DayTotals, TargetVisibility } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { panelClass } from "@/components/ui/panel";
import { formatPlain } from "@/lib/nutrition-format";

type Props = { totals: DayTotals; visible: TargetVisibility };

/**
 * The totals of a day (screens 5 and 9a to 9c): the kcal and the macros, one row each, all with the same size and weight, so kcal is never the largest
 * or the boldest number. There is NO total of the grams or the milliliters of food: the sum of the mass of everything eaten is a new intake number that
 * ADR 0029 does not ask for (safety decision of the tech lead, ADR 0030 addendum). The water has its own total beside the log. Each total adds only the entries that have that number, and the wording says exactly that: "Sum of the entries
 * with kcal", never a count such as "6 of 8 have calories" (owner decision 3). A total that no entry has is not drawn, never a 0. There is no target on this
 * screen, no remaining amount, no percentage, no bar, no ring and no colour (ADR 0029). Only the visible columns reach this component, so a hidden total is
 * not here, and with both hidden there is no totals block at all: the log is names, amounts as typed and water.
 */
export function DayTotalsBlock({ totals, visible }: Props) {
  const t = useTranslations("Nutrition");
  const locale = useLocale();
  const rows: { key: string; label: string; value: string }[] = [];
  if (visible.kcal && totals.kcal !== null) rows.push({ key: "kcal", label: t("totals.kcal"), value: t("valueKcal", { value: formatPlain(totals.kcal, locale) }) });
  if (visible.macros) {
    if (totals.protein_g !== null) rows.push({ key: "protein", label: t("totals.protein"), value: t("valueGrams", { value: formatPlain(totals.protein_g, locale) }) });
    if (totals.carbs_g !== null) rows.push({ key: "carbs", label: t("totals.carbs"), value: t("valueGrams", { value: formatPlain(totals.carbs_g, locale) }) });
    if (totals.fat_g !== null) rows.push({ key: "fat", label: t("totals.fat"), value: t("valueGrams", { value: formatPlain(totals.fat_g, locale) }) });
  }
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="totals-title" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="totals-title" className="text-xl font-bold tracking-tight text-ink">
          {t("totals.title")}
        </h2>
        <p className="text-sm text-gray">{t("totals.help")}</p>
      </div>
      <dl aria-label={t("aria.totalsList")} className={`${panelClass} gap-0 p-4 sm:p-5`}>
        {rows.map((row, index) => (
          <div key={row.key} className={`flex items-baseline justify-between gap-4 py-3 text-base text-ink ${index > 0 ? "border-t border-gray/25" : ""}`}>
            <dt>{row.label}</dt>
            <dd className="shrink-0 font-medium">{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
