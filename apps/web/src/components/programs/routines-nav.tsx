import { useTranslations } from "next-intl";
import { SegmentedControl } from "@/components/ui/segmented-control";

/**
 * The sub navigation of the Routines tab: My routines, Exercises (issue 143) and History (issue 152), in that order. Only the options
 * that exist are listed, so there is never a dead link. Exercises and History live under `/app/programs`, so Routines stays the active
 * item of the main navigation on all three.
 */
const OPTIONS = [
  { key: "programs", href: "/app/programs", label: "navPrograms" },
  { key: "exercises", href: "/app/programs/exercises", label: "navExercises" },
  { key: "history", href: "/app/programs/history", label: "navHistory" },
] as const;

export type RoutinesSection = (typeof OPTIONS)[number]["key"];

export function RoutinesNav({ current }: { current: RoutinesSection }) {
  const t = useTranslations("Programs.list");
  // One option is not a choice: the control only shows from two, so a lone pill never looks like a broken tab bar
  if (OPTIONS.length < 2) return null;
  // Three options do not fit a 375 px phone with the wide padding, so the compact spacing is used
  return <SegmentedControl compact label={t("navLabel")} options={OPTIONS.map((option) => ({ href: option.href, label: t(option.label), current: option.key === current }))} />;
}
