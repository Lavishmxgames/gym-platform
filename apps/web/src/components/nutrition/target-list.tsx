import { groupInForce, targetEditable, visibleValueKeys, type TargetGroup, type TargetRow, type TargetVisibility } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { StatusChip } from "@/components/ui/status-chip";
import { formatShortDay, weekdayName } from "@/lib/format";
import { TargetRowActions } from "./target-row-actions";

type Props = { groups: TargetGroup<TargetRow>[]; today: string; visible: TargetVisibility };

type Key = "kcal" | "proteinG" | "carbsG" | "fatG" | "waterMl";
const COLUMN: Record<Key, "kcal" | "protein_g" | "carbs_g" | "fat_g" | "water_ml"> = { kcal: "kcal", proteinG: "protein_g", carbsG: "carbs_g", fatG: "fat_g", waterMl: "water_ml" };

/** A number as typed, without trailing zeros: 2200 and 1.5, never 2200.00 */
const plain = (value: number) => String(Number(value.toFixed(2)));

/**
 * The saved targets, the newest group first. Each value is a label and a number of the same size and weight, kcal is not the largest or the
 * boldest, and there is no bar, ring or colour: it is a reference, not a score. Only the visible values were read, so a hidden one is not
 * here. "Applies today" says which group is in force today, as a fact. Nothing compares a group with anything.
 */
export function TargetList({ groups, today, visible }: Props) {
  const t = useTranslations("Nutrition");
  const locale = useLocale();
  const inForce = groupInForce(groups, today);
  if (groups.length === 0) return <p className="text-base text-gray">{t("targetEmpty")}</p>;

  const format = (key: Key, value: number) => (key === "kcal" ? t("valueKcal", { value: plain(value) }) : key === "waterMl" ? t("valueMl", { value: plain(value) }) : t("valueGrams", { value: plain(value) }));

  return (
    <ul aria-label={t("aria.savedTargets")} className="flex flex-col gap-4">
      {groups.map((group) => {
        const dateLabel = formatShortDay(group.validFrom, locale);
        return (
          <li key={group.validFrom} className="flex flex-col gap-4 rounded-3xl border border-gray/25 bg-surface p-4 text-ink sm:p-5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h3 className="text-lg font-semibold text-ink">{t("groupFrom", { date: dateLabel })}</h3>
              {inForce?.validFrom === group.validFrom ? (
                <StatusChip state="active" tone="tint">
                  {t("appliesToday")}
                </StatusChip>
              ) : null}
            </div>
            {group.rows.map((row, index) => {
              const rowLabel = row.weekday === null ? t("everyDay") : weekdayName(row.weekday, locale);
              const keys = visibleValueKeys(visible).filter((key) => typeof row[COLUMN[key]] === "number");
              const initial: Record<string, string> = {};
              for (const key of keys) initial[key] = plain(row[COLUMN[key]] as number);
              return (
                <div key={row.id} className={`flex flex-col gap-3 ${index > 0 ? "border-t border-gray/25 pt-4" : ""}`}>
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <h4 className="text-base font-semibold text-ink first-letter:uppercase">{rowLabel}</h4>
                    <TargetRowActions id={row.id} rowLabel={rowLabel} dateLabel={dateLabel} editable={targetEditable(group.validFrom, today)} visible={visible} initial={initial} />
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                    {keys.map((key) => (
                      <div key={key} className="flex min-w-0 flex-col gap-0.5">
                        <dt className="text-sm text-gray">{t(`values.${key}`)}</dt>
                        <dd className="text-base font-medium text-ink">{format(key, row[COLUMN[key]] as number)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              );
            })}
          </li>
        );
      })}
    </ul>
  );
}
