import { useTranslations } from "next-intl";
import { SegmentedControl } from "@/components/ui/segmented-control";

/**
 * The sub navigation of the Routines tab. Only the options that exist are listed: Programs today. History (issue 152) and
 * Exercises (issue 143) are added to this list in the pull request that builds each of them, so there is never a dead link.
 */
const OPTIONS = [{ key: "programs", href: "/app/programs", label: "navPrograms" }] as const;

export type RoutinesSection = (typeof OPTIONS)[number]["key"];

export function RoutinesNav({ current }: { current: RoutinesSection }) {
  const t = useTranslations("Programs.list");
  // One option is not a choice: the control only shows from two, so a lone pill never looks like a broken tab bar
  if (OPTIONS.length < 2) return null;
  return <SegmentedControl label={t("navLabel")} options={OPTIONS.map((option) => ({ href: option.href, label: t(option.label), current: option.key === current }))} />;
}
