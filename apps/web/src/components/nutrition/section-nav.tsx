import { useTranslations } from "next-intl";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { NUTRITION_SECTIONS, type NutritionSectionId } from "@/lib/nutrition-sections";

/**
 * The sections of nutrition as links to pages. It is drawn only when there is more than one section, so with the targets alone there is no
 * lone tab (issue 210 adds the log and my foods, and the control appears). `current` marks the page you are on.
 */
export function NutritionSectionNav({ current }: { current: NutritionSectionId }) {
  const t = useTranslations("Nutrition");
  if (NUTRITION_SECTIONS.length < 2) return null;
  return <SegmentedControl compact label={t("sectionsLabel")} options={NUTRITION_SECTIONS.map((section) => ({ href: section.href, label: t(`sections.${section.id}`), current: section.id === current }))} />;
}
