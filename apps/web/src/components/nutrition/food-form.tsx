"use client";

import { FOOD_LIMITS, type TargetVisibility } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { createFoodAction, updateFoodAction, type FoodFieldError, type FoodState } from "@/app/actions/nutrition-foods";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, helpClass, inputClass, labelClass } from "@/components/ui/field";
import { panelClass, panelTitleClass } from "@/components/ui/panel";
import { inputText } from "@/lib/nutrition-format";
import type { FoodOption } from "./log-types";

const MAX_KEY = FOOD_LIMITS.portionsPerFood;

const VALUE_FIELDS = [
  { name: "kcal", column: "kcal_per_100g", group: "kcal", max: FOOD_LIMITS.kcalPer100gMax },
  { name: "proteinG", column: "protein_g", group: "macros", max: FOOD_LIMITS.macroPer100gMax },
  { name: "carbsG", column: "carbs_g", group: "macros", max: FOOD_LIMITS.macroPer100gMax },
  { name: "fatG", column: "fat_g", group: "macros", max: FOOD_LIMITS.macroPer100gMax },
] as const;

type Translator = ReturnType<typeof useTranslations>;
type PortionRow = { key: number; id: string; label: string; grams: string };

function fieldText(t: Translator, code: FoodFieldError, max?: number): string {
  if (code === "number") return t("value_number");
  if (code === "range") return t("value_range", { max: max ?? 0 });
  return t(code);
}

function formText(t: Translator, error: NonNullable<FoodState["error"]>): string {
  if (error === "limit_reached") return t("limit_foods");
  if (error === "not_editable") return t("not_editable_food");
  if (error === "restored") return t("food_restored");
  if (error === "partial") return t("food_partial");
  if (error === "created_without_portions") return t("food_created_without_portions");
  return t(error);
}

/**
 * The form to create or edit an own food (screen 7b): a name, the values per 100 g (every one optional, and only the visible ones have a field) and the
 * portions, each a name and its grams (a cup of this food is a portion with grams, never 240 ml). The limits are said in words, not as a judgment. What was
 * typed stays after an error. A hidden value has no field, so it is not sent, and an edit leaves it as it was. One filled button: save.
 */
export function FoodForm({ food, visible }: { food?: FoodOption | undefined; visible: TargetVisibility }) {
  const t = useTranslations("Nutrition");
  const f = useTranslations("Nutrition.foods");
  const errors = useTranslations("Nutrition.errors");
  const a = useTranslations("Nutrition.aria");
  const editing = food !== undefined;
  const [state, formAction, pending] = useActionState<FoodState, FormData>(editing ? updateFoodAction : createFoodAction, {});
  const statusId = useId();
  const [name, setName] = useState(food?.name ?? "");
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(VALUE_FIELDS.map((field) => [field.name, inputText(food?.[field.column])])));
  const [portions, setPortions] = useState<PortionRow[]>(() => (food?.portions ?? []).map((portion, index) => ({ key: index, id: portion.id, label: portion.label, grams: inputText(portion.grams) })));

  const fieldErrors = state.fieldErrors ?? {};
  const message = (field: string, max?: number) => (fieldErrors[field] ? fieldText(errors, fieldErrors[field] as FoodFieldError, max) : undefined);
  const visibleFields = VALUE_FIELDS.filter((field) => (field.group === "kcal" ? visible.kcal : visible.macros));

  const addPortion = () =>
    setPortions((rows) => {
      if (rows.length >= MAX_KEY) return rows;
      const key = Array.from({ length: MAX_KEY }, (_, index) => index).find((index) => !rows.some((row) => row.key === index)) ?? 0;
      return [...rows, { key, id: "", label: "", grams: "" }];
    });
  const updatePortion = (key: number, patch: Partial<PortionRow>) => setPortions((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  return (
    <form action={formAction} className={panelClass} noValidate aria-labelledby="food-form-title">
      {editing ? <input type="hidden" name="foodId" value={food.id} /> : null}
      <div className="flex flex-col gap-2">
        <h2 id="food-form-title" className={panelTitleClass}>
          {editing ? f("formEdit") : f("formNew")}
        </h2>
        <p className={helpClass}>{f("formIntro")}</p>
      </div>

      <Field label={f("name")} help={f("nameHelp")} error={message("name")}>
        {(control) => <input {...control} name="name" type="text" autoComplete="off" maxLength={FOOD_LIMITS.nameMax} value={name} onChange={(event) => setName(event.target.value)} className={inputClass} />}
      </Field>

      {visibleFields.length > 0 ? (
        <fieldset className="flex min-w-0 flex-col gap-4">
          <legend className={`${labelClass} mb-2`}>{f("valuesTitle")}</legend>
          <p className={helpClass}>{f("valuesHelp")}</p>
          {visible.macros ? <p className={helpClass}>{f("macroHelp")}</p> : null}
          <div className="grid grid-cols-1 items-start gap-4 min-[480px]:grid-cols-2">
            {visibleFields.map((field) => (
              <Field key={field.name} label={t(`fields.${field.name}`)} error={message(field.name, field.max)}>
                {(control) => (
                  <input {...control} name={field.name} type="text" inputMode="decimal" autoComplete="off" value={values[field.name] ?? ""} onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.value }))} className={inputClass} />
                )}
              </Field>
            ))}
          </div>
          {fieldErrors.macros ? <FormMessage tone="error">{errors("macro_sum")}</FormMessage> : null}
        </fieldset>
      ) : null}

      <fieldset className="flex min-w-0 flex-col gap-4">
        <legend className={`${labelClass} mb-2`}>{f("portionsTitle")}</legend>
        <p className={helpClass}>{f("portionsHelp")}</p>
        {portions.map((row, index) => (
          <div key={row.key} role="group" aria-label={a("portionRow", { number: index + 1 })} className="flex min-w-0 flex-col gap-4 rounded-2xl border border-gray/25 p-4">
            <input type="hidden" name={`portion_${row.key}_id`} value={row.id} />
            <div className="grid grid-cols-1 items-start gap-4 min-[480px]:grid-cols-2">
              <Field label={f("portionLabel")} error={message(`portion_${row.key}_label`)}>
                {(control) => <input {...control} name={`portion_${row.key}_label`} type="text" autoComplete="off" maxLength={FOOD_LIMITS.portionLabelMax} value={row.label} onChange={(event) => updatePortion(row.key, { label: event.target.value })} className={inputClass} />}
              </Field>
              <Field label={f("portionGrams")} error={message(`portion_${row.key}_grams`)}>
                {(control) => <input {...control} name={`portion_${row.key}_grams`} type="text" inputMode="decimal" autoComplete="off" value={row.grams} onChange={(event) => updatePortion(row.key, { grams: event.target.value })} className={inputClass} />}
              </Field>
            </div>
            <Button variant="secondary" onClick={() => setPortions((rows) => rows.filter((item) => item.key !== row.key))} className="self-start">
              {f("portionRemove")}
            </Button>
          </div>
        ))}
        {portions.length < MAX_KEY ? (
          <Button variant="secondary" onClick={addPortion} className="self-start">
            {f("portionAdd")}
          </Button>
        ) : null}
      </fieldset>

      <div id={statusId} aria-live="polite" className="empty:hidden">
        {state.error ? <FormMessage tone="error">{formText(errors, state.error)}</FormMessage> : null}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending} aria-describedby={statusId} className="disabled:opacity-60 max-sm:w-full">
          {f("save")}
        </Button>
        <Button href="/app/nutrition/foods" variant="secondary" className="max-sm:w-full">
          {t("cancel")}
        </Button>
      </div>
    </form>
  );
}
