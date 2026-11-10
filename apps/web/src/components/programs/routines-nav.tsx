import { useTranslations } from "next-intl";
import { SegmentedControl } from "@/components/ui/segmented-control";

/**
 * The sub navigation of the Routines tab. Only the options that exist are listed: My routines and Exercises (issue 143) today.
 * History (issue 152) is added to this list in the pull request that builds it, so there is never a dead link.
 */
const OPTIONS = [
  { key: "programs", href: "/app/programs", label: "navPrograms" },
  { key: "exercises", href: "/app/programs/exercises", label: "navExercises" },
] as const;

export type RoutinesSection = (typeof OPTIONS)[number]["key"];

export function RoutinesNav({ current }: { current: RoutinesSection }) {
  const t = useTranslations("Programs.list");
  // One option is not a choice: the control only shows from two, so a lone pill never looks like a broken tab bar
  if (OPTIONS.length < 2) return null;
  return <SegmentedControl label={t("navLabel")} options={OPTIONS.map((option) => ({ href: option.href, label: t(option.label), current: option.key === current }))} />;
}
