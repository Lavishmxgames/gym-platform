"use client";

import { MEALS, type Meal, type TargetVisibility } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useState, type ReactNode } from "react";
import { deleteLogEntryAction, deleteWaterAction } from "@/app/actions/nutrition-log";
import { Button } from "@/components/ui/button";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { summaryLinkClass } from "@/components/ui/text-link";
import { formatPlain } from "@/lib/nutrition-format";
import { EntrySheet } from "./entry-sheet";
import { InlineRemove } from "./inline-remove";
import type { EntryItem, FoodOption, WaterItem } from "./log-types";
import { NutritionFooter } from "./nutrition-footer";
import { NutritionSectionNav } from "./section-nav";
import { WaterSheet } from "./water-sheet";

type Props = {
  day: string;
  dayLabel: string;
  /** True for a day older than the window of 14 days: it can be viewed and entries removed, nothing is added or edited (ADR 0030) */
  readOnly: boolean;
  entries: EntryItem[];
  water: WaterItem[];
  waterTotal: number | null;
  foods: FoodOption[];
  visible: TargetVisibility;
  /** Server rendered: the saved and removed notices, the day picker and the day totals. They take no part in the state of the sheets */
  notices: ReactNode;
  picker: ReactNode;
  totals: ReactNode;
};

type SheetState = { kind: "add"; meal: Meal } | { kind: "edit"; id: string } | { kind: "water" } | null;

const ArrowIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="shrink-0">
    <path d="M6 3.5L10.5 8 6 12.5" />
  </svg>
);

/**
 * The daily log (screens 5, 9a to 9c and 10b): the entries of one day by meal, the water and the day totals. Each entry shows its name first and the amount
 * as it was typed, and the numbers after it in the same small gray text: kcal is never the largest or the boldest number. Nothing here compares anything with
 * a target, a bar, a ring or a colour. Outside the window of 14 days it is read only, and removing is still allowed. It owns the state of the sheets (add,
 * edit, water), which are mounted only while open. The values come from the columns the person may see, so a hidden value is not drawn because it never arrived.
 */
export function LogBoard({ day, dayLabel, readOnly, entries, water, waterTotal, foods, visible, notices, picker, totals }: Props) {
  const t = useTranslations("Nutrition");
  const l = useTranslations("Nutrition.log");
  const e = useTranslations("Nutrition.entry");
  const w = useTranslations("Nutrition.water");
  const a = useTranslations("Nutrition.aria");
  const locale = useLocale();
  const [sheet, setSheet] = useState<SheetState>(null);
  const close = useCallback(() => setSheet(null), []);

  const typedAmount = (value: number | null, unit: EntryItem["enteredUnit"], label: string | null): string | null => {
    if (value === null || unit === null) return null;
    const plain = formatPlain(value, locale);
    if (unit === "portion") return e("portionAmount", { value: plain, label: label ?? "" });
    if (unit === "cup_liquid") return e("typedMeasure", { value: plain, unit: t("units.cup_liquid_short") });
    return e("typedUnit", { value: plain, unit: t(`units.${unit}`) });
  };
  const canonical = (grams: number | null, ml: number | null, unit: EntryItem["enteredUnit"]): string | null => {
    // The canonical value is repeated only when it says something the typed one does not: 6 oz is 170.1 g, 180 g is 180 g
    if (unit === "g" || unit === "ml") return null;
    if (grams !== null) return t("valueGrams", { value: formatPlain(grams, locale) });
    if (ml !== null) return t("valueMl", { value: formatPlain(ml, locale) });
    return null;
  };

  const facts = (entry: EntryItem): string => {
    const parts: string[] = [];
    const base = canonical(entry.grams, entry.ml, entry.enteredUnit);
    if (base) parts.push(base);
    if (typeof entry.kcal === "number") parts.push(t("valueKcal", { value: formatPlain(entry.kcal, locale) }));
    if (typeof entry.protein_g === "number") parts.push(e("protein", { value: formatPlain(entry.protein_g, locale) }));
    if (typeof entry.carbs_g === "number") parts.push(e("carbs", { value: formatPlain(entry.carbs_g, locale) }));
    if (typeof entry.fat_g === "number") parts.push(e("fat", { value: formatPlain(entry.fat_g, locale) }));
    return parts.join(" · ");
  };

  const editing = sheet?.kind === "edit" ? entries.find((entry) => entry.id === sheet.id) : undefined;

  return (
    <Page>
      <PageHeader
        title={t("title")}
        intro={t("logIntro")}
        action={
          readOnly ? (
            <Button href="/app/nutrition/log" variant="secondary">
              {l("goToToday")}
            </Button>
          ) : (
            <Button onClick={() => setSheet({ kind: "add", meal: "breakfast" })}>{l("addEntry")}</Button>
          )
        }
      />
      <NutritionSectionNav current="log" />
      {notices}
      {picker}
      <h2 className="text-xl font-bold tracking-tight text-ink first-letter:uppercase">{dayLabel}</h2>
      {readOnly ? (
        <p role="note" className="max-w-prose text-base text-ink">
          {l("readOnly")}
        </p>
      ) : null}
      {entries.length === 0 && water.length === 0 ? <p className="text-base text-gray">{l("emptyDay")}</p> : null}

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex min-w-0 flex-col gap-8">
          {MEALS.map((meal) => {
            const items = entries.filter((entry) => entry.meal === meal);
            // A day that can no longer be edited lists only the meals that have entries
            if (readOnly && items.length === 0) return null;
            const mealName = t(`meals.${meal}`);
            return (
              <section key={meal} aria-labelledby={`meal-${meal}`} className="flex min-w-0 flex-col">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-gray/25 pb-1">
                  <h3 id={`meal-${meal}`} className="text-lg font-semibold text-ink">
                    {mealName}
                  </h3>
                  {readOnly ? null : (
                    <button type="button" onClick={() => setSheet({ kind: "add", meal })} className={`${summaryLinkClass} gap-1.5`}>
                      {l("addToMeal", { meal: mealName.toLocaleLowerCase(locale) })}
                      <ArrowIcon />
                    </button>
                  )}
                </div>
                {items.length > 0 ? (
                  <ul aria-label={a("entriesOf", { meal: mealName })} className="flex flex-col">
                    {items.map((entry) => {
                      const typedText = typedAmount(entry.enteredValue, entry.enteredUnit, entry.portionLabel);
                      const factsText = facts(entry);
                      return (
                        <li key={entry.id} className="flex flex-col gap-2 border-b border-gray/25 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                          <div className="flex min-w-0 flex-col gap-1">
                            <p className="text-base font-semibold break-words text-ink">{entry.name}</p>
                            {typedText ? <p className="text-base text-ink">{typedText}</p> : null}
                            {factsText ? <p className="text-sm text-gray">{factsText}</p> : null}
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-x-4">
                            {readOnly ? null : (
                              <button type="button" onClick={() => setSheet({ kind: "edit", id: entry.id })} aria-label={a("editEntry", { name: entry.name })} className={`${summaryLinkClass} min-w-11 justify-center`}>
                                {t("edit")}
                              </button>
                            )}
                            <InlineRemove action={deleteLogEntryAction} fields={{ entryId: entry.id, day }} question={l("removeQuestion")} label={a("removeEntry", { name: entry.name })} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </section>
            );
          })}
        </div>

        <aside className="flex min-w-0 flex-col gap-8">
          <section aria-labelledby="water-title" className="flex flex-col gap-3">
            <h2 id="water-title" className="text-xl font-bold tracking-tight text-ink">
              {w("title")}
            </h2>
            <Panel as="div" className="gap-4">
              {water.length > 0 ? (
                <>
                  <dl className="flex items-baseline justify-between gap-4 text-base text-ink">
                    <dt>{w("logged")}</dt>
                    <dd className="font-medium">{t("valueMl", { value: formatPlain(waterTotal ?? 0, locale) })}</dd>
                  </dl>
                  <ul aria-label={w("list")} className="flex flex-col">
                    {water.map((item) => {
                      const typedText = typedAmount(item.enteredValue, item.enteredUnit, null);
                      const amountText = t("valueMl", { value: formatPlain(item.ml, locale) });
                      return (
                        <li key={item.id} className="flex items-start justify-between gap-4 border-t border-gray/25 py-3">
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <p className="text-base text-ink">{typedText}</p>
                            {item.enteredUnit !== "ml" ? <p className="text-sm text-gray">{amountText}</p> : null}
                          </div>
                          <InlineRemove action={deleteWaterAction} fields={{ waterId: item.id, day }} question={l("removeWaterQuestion")} label={a("removeWater", { amount: typedText ?? amountText })} />
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : (
                <p className="text-base text-gray">{w("empty")}</p>
              )}
              {readOnly ? null : (
                <Button variant="secondary" onClick={() => setSheet({ kind: "water" })} className="self-start">
                  {w("add")}
                </Button>
              )}
            </Panel>
          </section>
          {totals}
        </aside>
      </div>

      <NutritionFooter />

      {sheet?.kind === "add" ? <EntrySheet key="add" day={day} dayLabel={dayLabel} meal={sheet.meal} foods={foods} visible={visible} onClose={close} /> : null}
      {sheet?.kind === "edit" && editing ? <EntrySheet key={editing.id} day={day} dayLabel={dayLabel} meal={editing.meal} foods={foods} visible={visible} entry={editing} onClose={close} /> : null}
      {sheet?.kind === "water" ? <WaterSheet key="water" day={day} dayLabel={dayLabel} onClose={close} /> : null}
    </Page>
  );
}
