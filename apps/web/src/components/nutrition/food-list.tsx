"use client";

import { type TargetVisibility } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { deleteFoodAction } from "@/app/actions/nutrition-foods";
import { Field, helpClass, inputClass } from "@/components/ui/field";
import { summaryLinkClass } from "@/components/ui/text-link";
import { Link } from "@/i18n/navigation";
import { formatPlain } from "@/lib/nutrition-format";
import { InlineRemove } from "./inline-remove";
import type { FoodOption } from "./log-types";

/** Lower case without accents, so "platano" finds "Plátano". The filter is only a comparison of text in the browser */
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * The list of own foods (screen 7a): alphabetical, never ordered by calories and never with one food highlighted (ADR 0029). The only way to find one is a
 * filter by name. It runs in the browser on the list that is already here: what is typed is NOT sent anywhere, not in the address, not in a request (ADR
 * 0030: never put nutrition data in an address). Per 100 g values show only when the person sees them, and with calories and macros both hidden the
 * row is the name and the portions. A food with no values is valid and says so, only when the values are visible to say it about.
 */
export function FoodList({ foods, visible }: { foods: FoodOption[]; visible: TargetVisibility }) {
  const t = useTranslations("Nutrition");
  const f = useTranslations("Nutrition.foods");
  const a = useTranslations("Nutrition.aria");
  const e = useTranslations("Nutrition.entry");
  const locale = useLocale();
  const [query, setQuery] = useState("");
  const listId = useId();
  const shown = query.trim() === "" ? foods : foods.filter((food) => fold(food.name).includes(fold(query.trim())));
  const showsValues = visible.kcal || visible.macros;

  const values = (food: FoodOption): string => {
    const parts: string[] = [];
    if (visible.kcal && typeof food.kcal_per_100g === "number") parts.push(t("valueKcal", { value: formatPlain(food.kcal_per_100g, locale) }));
    if (visible.macros) {
      if (typeof food.protein_g === "number") parts.push(e("protein", { value: formatPlain(food.protein_g, locale) }));
      if (typeof food.carbs_g === "number") parts.push(e("carbs", { value: formatPlain(food.carbs_g, locale) }));
      if (typeof food.fat_g === "number") parts.push(e("fat", { value: formatPlain(food.fat_g, locale) }));
    }
    return parts.join(" · ");
  };

  if (foods.length === 0) return <p className="text-base text-gray">{f("empty")}</p>;
  return (
    <div className="flex flex-col gap-5">
      <Field label={f("filterLabel")} help={f("filterHelp")}>
        {(control) => <input {...control} type="text" role="searchbox" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} aria-controls={listId} className={inputClass} />}
      </Field>
      <div aria-live="polite" className="empty:hidden">
        {shown.length === 0 ? <p className={helpClass}>{f("noMatch")}</p> : null}
      </div>
      <ul id={listId} aria-label={a("foodsList")} className="flex flex-col">
        {shown.map((food) => {
          const valuesText = values(food);
          return (
            <li key={food.id} className="flex flex-col gap-2 border-b border-gray/25 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
              <div className="flex min-w-0 flex-col gap-1">
                <p className="text-base font-semibold break-words text-ink">{food.name}</p>
                {showsValues ? <p className="text-sm text-gray">{valuesText ? `${f("per100")}: ${valuesText}` : f("noValues")}</p> : null}
                {food.portions.length > 0 ? (
                  <p className="text-sm text-gray">{`${f("portions")}: ${food.portions.map((portion) => f("portionItem", { label: portion.label, grams: formatPlain(portion.grams, locale) })).join(", ")}`}</p>
                ) : null}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-x-4">
                <Link href={`/app/nutrition/foods/${food.id}`} aria-label={a("editFood", { name: food.name })} className={`${summaryLinkClass} min-w-11 justify-center`}>
                  {t("edit")}
                </Link>
                <InlineRemove action={deleteFoodAction} fields={{ foodId: food.id }} question={f("removeQuestion")} label={a("removeFood", { name: food.name })} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
