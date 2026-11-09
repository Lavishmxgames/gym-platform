import { useTranslations } from "next-intl";
import { AlertIcon } from "@/components/ui/icons";
import { Link } from "@/i18n/navigation";
import { Section } from "@/components/ui/section";
import type { Loaded, SummaryModel } from "./types";

// The colour of a card is its place in the row, never its value: royal, navy, sky, tint. Every pair is in the contrast table
// of ADR 0014 (surface on royal 9.71 to 1, surface on navy 15.07, ink on sky 7.90, navy on tint). No gradient, no red, no green.
const positions = ["bg-royal text-surface", "bg-navy text-surface", "bg-sky text-ink", "bg-tint text-navy"] as const;

type Slot = { key: string; label: string; body: Loaded<{ value: string; context: string } | null>; empty: string };

/**
 * A row of facts: the latest weight, the workouts finished this month, the check-ins of the last seven days and the
 * heaviest load of the last exercise trained. A card that is not drawn (the weight when hidden, the load when the unit is
 * unknown) leaves the others to take the colours by their new position. Each card fails on its own, with an icon and words
 * and a link to load the page again. The weight is only a value and its date: no change, no arrow, no goal.
 */
export function SummaryCards({ model, retryHref }: { model: SummaryModel; retryHref: string }) {
  const t = useTranslations("Progress.cards");
  const slots: Slot[] = [];
  if (model.weight) {
    slots.push({
      key: "weight",
      label: t("weight"),
      body: model.weight.ok ? { ok: true, value: model.weight.value ? { value: model.weight.value.value, context: model.weight.value.day } : null } : { ok: false },
      empty: t("weightEmpty"),
    });
  }
  const { workouts, checkIns } = model;
  if (workouts) {
    slots.push({
      key: "workouts",
      label: t("workouts"),
      body: workouts.ok ? { ok: true, value: { value: String(workouts.value.count), context: t("workoutsContext", { month: workouts.value.month }) } } : { ok: false },
      empty: "",
    });
  }
  if (checkIns) {
    slots.push({
      key: "checkIns",
      label: t("checkIns"),
      body: checkIns.ok ? { ok: true, value: { value: t("checkInsValue", { count: checkIns.value.count, total: checkIns.value.total }), context: t("checkInsContext") } } : { ok: false },
      empty: "",
    });
  }
  if (model.load) {
    slots.push({
      key: "load",
      label: t("load"),
      body: model.load.ok ? { ok: true, value: model.load.value ? { value: model.load.value.value, context: t("loadContext", { name: model.load.value.name, day: model.load.value.day }) } : null } : { ok: false },
      empty: t("loadEmpty"),
    });
  }
  // Nothing to show (the profile cannot be read, so even the day is unknown): no empty row
  if (slots.length === 0) return null;
  return (
    <Section id="summary" title={t("title")} subtitle={t("subtitle")}>
      <ul className={`grid grid-cols-2 gap-3 ${slots.length === 4 ? "xl:grid-cols-4" : slots.length === 3 ? "xl:grid-cols-3" : ""}`}>
        {slots.map((slot, index) => (
          <li key={slot.key} className={`flex min-w-0 flex-col gap-3 rounded-3xl p-4 sm:p-5 ${positions[index % positions.length]}`}>
            <dl className="flex flex-col gap-3">
              <dt className="text-sm font-semibold [overflow-wrap:anywhere]">{slot.label}</dt>
              {slot.body.ok ? (
                slot.body.value ? (
                  <>
                    <dd className="border-t border-current/25 pt-3 font-display text-title font-bold tracking-tight tabular-nums [overflow-wrap:anywhere]">{slot.body.value.value}</dd>
                    <dd className="text-sm [overflow-wrap:anywhere]">{slot.body.value.context}</dd>
                  </>
                ) : (
                  <dd className="border-t border-current/25 pt-3 text-base [overflow-wrap:anywhere]">{slot.empty}</dd>
                )
              ) : (
                <dd className="flex flex-col items-start gap-1 border-t border-current/25 pt-3 text-base">
                  <span className="flex items-start gap-2">
                    <AlertIcon className="mt-0.5" />
                    <span>{t("error")}</span>
                  </span>
                  <Link href={retryHref} className="inline-flex min-h-11 items-center font-semibold text-current underline hover:text-current">
                    {t("retry")}
                  </Link>
                </dd>
              )}
            </dl>
          </li>
        ))}
      </ul>
    </Section>
  );
}
