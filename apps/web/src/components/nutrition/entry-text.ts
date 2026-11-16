import { useLocale, useTranslations } from "next-intl";
import type { EntryUnit } from "@gym/shared";
import { formatPlain } from "@/lib/nutrition-format";

/** What a line of the log or of a menu needs to be told: the amount as it was typed, the canonical amount and the numbers that are visible */
export type FactsInput = {
  grams: number | null;
  ml: number | null;
  enteredUnit: EntryUnit | null;
  kcal?: number | null | undefined;
  protein_g?: number | null | undefined;
  carbs_g?: number | null | undefined;
  fat_g?: number | null | undefined;
};

/**
 * The words of an amount, shared by the log and the menus so that the same amount reads the same in both: the amount AS TYPED first (1.5 oz stays 1.5 oz),
 * the canonical value only when it says something the typed one does not, and the numbers after it in small gray text. A number that is hidden is not in
 * the input (it was never read), so it cannot be told. Nothing is added up, compared or coloured
 */
export function useEntryText() {
  const t = useTranslations("Nutrition");
  const e = useTranslations("Nutrition.entry");
  const locale = useLocale();

  const typedAmount = (value: number | null, unit: EntryUnit | null, label: string | null): string | null => {
    if (value === null || unit === null) return null;
    const plain = formatPlain(value, locale);
    if (unit === "portion") return e("portionAmount", { value: plain, label: label ?? "" });
    if (unit === "cup_liquid") return e("typedMeasure", { value: plain, unit: t("units.cup_liquid_short") });
    return e("typedUnit", { value: plain, unit: t(`units.${unit}`) });
  };

  const canonical = (grams: number | null, ml: number | null, unit: EntryUnit | null): string | null => {
    // The canonical value is repeated only when it says something the typed one does not: 6 oz is 170.1 g, 180 g is 180 g
    if (unit === "g" || unit === "ml") return null;
    if (grams !== null) return t("valueGrams", { value: formatPlain(grams, locale) });
    if (ml !== null) return t("valueMl", { value: formatPlain(ml, locale) });
    return null;
  };

  const facts = (entry: FactsInput): string => {
    const parts: string[] = [];
    const base = canonical(entry.grams, entry.ml, entry.enteredUnit);
    if (base) parts.push(base);
    if (typeof entry.kcal === "number") parts.push(t("valueKcal", { value: formatPlain(entry.kcal, locale) }));
    if (typeof entry.protein_g === "number") parts.push(e("protein", { value: formatPlain(entry.protein_g, locale) }));
    if (typeof entry.carbs_g === "number") parts.push(e("carbs", { value: formatPlain(entry.carbs_g, locale) }));
    if (typeof entry.fat_g === "number") parts.push(e("fat", { value: formatPlain(entry.fat_g, locale) }));
    return parts.join(" · ");
  };

  return { typedAmount, canonical, facts };
}
