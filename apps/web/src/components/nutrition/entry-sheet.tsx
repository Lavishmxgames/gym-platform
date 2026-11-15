"use client";

import { buildAmount, FOOD_LIMITS, LOG_LIMITS, MEALS, parseAmountText, scaleFoodValues, type EntryUnit, type EntryValues, type Meal, type TargetVisibility } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { saveLogEntryAction, updateLogEntryAction, type LogFieldError, type LogState } from "@/app/actions/nutrition-log";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, helpClass, inputClass, labelClass, selectClass } from "@/components/ui/field";
import { TextLink } from "@/components/ui/text-link";
import { formatPlain, inputText } from "@/lib/nutrition-format";
import type { EntryItem, FoodOption } from "./log-types";
import { Sheet } from "./sheet";

type Props = {
  /** The day of the entry, a calendar day inside the window */
  day: string;
  dayLabel: string;
  /** The meal that the button that opened the sheet belongs to */
  meal: Meal;
  foods: FoodOption[];
  visible: TargetVisibility;
  /** Set to edit one saved entry. Left out to add a new one */
  entry?: EntryItem | undefined;
  onClose: () => void;
};

const VALUE_FIELDS = [
  { name: "kcal", column: "kcal", group: "kcal", max: LOG_LIMITS.kcalMax },
  { name: "proteinG", column: "protein_g", group: "macros", max: LOG_LIMITS.macroMax },
  { name: "carbsG", column: "carbs_g", group: "macros", max: LOG_LIMITS.macroMax },
  { name: "fatG", column: "fat_g", group: "macros", max: LOG_LIMITS.macroMax },
] as const;

const ALL_UNITS: EntryUnit[] = ["g", "oz", "ml", "fl_oz", "cup_liquid", "portion"];
const FREE_UNITS: EntryUnit[] = ["g", "oz", "ml", "fl_oz", "cup_liquid"];
const FOOD_UNITS: EntryUnit[] = ["g", "oz", "portion"];

type Translator = ReturnType<typeof useTranslations>;

/** The sentence of a field problem. A bad number reads differently on the amount and on a nutrient value */
function fieldText(t: Translator, field: string, code: LogFieldError, max?: number): string {
  if (code === "number") return t(field === "amount" ? "amount_number" : "value_number");
  if (code === "range") return field === "amount" ? t("amount_range") : t("value_range", { max: max ?? 0 });
  return t(code);
}

/** The sentence of a problem of the whole form. The cap and the not editable case say what they are about */
function formText(t: Translator, error: NonNullable<LogState["error"]>): string {
  if (error === "limit_reached") return t("limit_log");
  if (error === "not_editable") return t("not_editable_entry");
  return t(error);
}

/**
 * The form of one log entry (screens 6a, 6b and 10a): quick (a name, an optional amount and optional numbers) or from an own food (the name, the
 * grams of a portion and the values per 100 g are copied at write time, and arrive here prefilled and editable). Only the value fields that the person
 * may see exist: a hidden one has no field, so nothing of it is sent. Every field is controlled, so after an error what was typed is still here.
 * One filled button: save. Red is only for a field that cannot be saved.
 */
export function EntrySheet({ day, dayLabel, meal, foods, visible, entry, onClose }: Props) {
  const t = useTranslations("Nutrition");
  const e = useTranslations("Nutrition.entry");
  const errors = useTranslations("Nutrition.errors");
  const locale = useLocale();
  const editing = entry !== undefined;
  const [state, formAction, pending] = useActionState<LogState, FormData>(editing ? updateLogEntryAction : saveLogEntryAction, {});
  const statusId = useId();

  const [mode, setMode] = useState<"quick" | "food">("quick");
  const [mealValue, setMealValue] = useState<Meal>(entry?.meal ?? meal);
  const [name, setName] = useState(entry?.name ?? "");
  const [amount, setAmount] = useState(entry?.enteredValue !== null && entry?.enteredValue !== undefined ? inputText(entry.enteredValue) : "");
  const [unit, setUnit] = useState<EntryUnit>(entry?.enteredUnit ?? "g");
  const [foodId, setFoodId] = useState("");
  const [portionId, setPortionId] = useState("");
  // What the person typed in a value field. A field that was never touched shows the copy of the food, an emptied one stays empty
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    entry ? Object.fromEntries(VALUE_FIELDS.filter((field) => entry[field.column] !== undefined).map((field) => [field.name, inputText(entry[field.column])])) : {},
  );

  const food = !editing && mode === "food" ? (foods.find((item) => item.id === foodId) ?? null) : null;
  const portion = food?.portions.find((item) => item.id === portionId) ?? null;
  const keepsPortion = editing && entry.enteredUnit === "portion";
  const hasFood = editing ? entry.hasFood || keepsPortion : food !== null;
  const keptPortion = keepsPortion && entry.enteredValue && entry.grams ? { label: entry.portionLabel ?? "", grams: entry.grams / entry.enteredValue } : null;
  const parsedAmount = parseAmountText(amount);
  const built = buildAmount({ value: parsedAmount, unit, hasFood, portion: editing ? keptPortion : portion });
  const grams = built.ok ? built.amount.grams : null;
  const copied: EntryValues = food ? scaleFoodValues(food, grams) : { kcal: null, protein_g: null, carbs_g: null, fat_g: null };

  // Which units work. With a food: g, oz and a portion. Without: everything but a portion. An old entry keeps what it can keep (the server checks again)
  const allowedUnits: EntryUnit[] = editing ? (hasFood ? (keepsPortion ? FOOD_UNITS : ["g", "oz"]) : FREE_UNITS) : mode === "food" ? FOOD_UNITS : FREE_UNITS;
  const shownUnits: EntryUnit[] = editing ? allowedUnits : ALL_UNITS;
  const unitLabel = (item: EntryUnit) => {
    const label = item === "portion" && keepsPortion && entry.portionLabel ? `${t("units.portion")} (${entry.portionLabel})` : t(`units.${item}`);
    if (allowedUnits.includes(item)) return label;
    return item === "portion" && mode === "quick" ? e("portionNeedsFood") : e("unavailableWithFood", { unit: label });
  };

  const changeMode = (next: "quick" | "food") => {
    setMode(next);
    setFoodId("");
    setPortionId("");
    setUnit("g");
    setTyped({});
  };
  const chooseFood = (id: string) => {
    setFoodId(id);
    setPortionId("");
    setTyped({});
    if (!FOOD_UNITS.includes(unit)) setUnit("g");
  };

  // The sheet closes by itself when the save worked: the action redirects, and a state with no problem after the work is the sign of it
  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && !pending && !state.error && !state.fieldErrors) onClose();
    wasPending.current = pending;
  }, [pending, state, onClose]);

  const fieldErrors = state.fieldErrors ?? {};
  const message = (field: string, max?: number) => (fieldErrors[field] ? fieldText(errors, field, fieldErrors[field] as LogFieldError, max) : undefined);
  const shownValue = (field: (typeof VALUE_FIELDS)[number]) => typed[field.name] ?? (food ? inputText(copied[field.column]) : "");
  const visibleFields = VALUE_FIELDS.filter((field) => (field.group === "kcal" ? visible.kcal : visible.macros));
  const willLog =
    food && grams !== null && parsedAmount !== null && !Number.isNaN(parsedAmount)
      ? e("willLog", {
          amount: unit === "portion" ? e("portionAmount", { value: formatPlain(parsedAmount, locale), label: portion?.label ?? "" }) : e("typedUnit", { value: formatPlain(parsedAmount, locale), unit: t(`units.${unit}`) }),
          grams: formatPlain(grams, locale),
        })
      : null;

  return (
    <Sheet title={editing ? e("editTitle") : e("sheetTitle")} onClose={onClose}>
      <form action={formAction} className="flex flex-col gap-5" noValidate>
        <input type="hidden" name="day" value={day} />
        {editing ? <input type="hidden" name="entryId" value={entry.id} /> : null}
        <p className={helpClass}>{e("dayLine", { day: dayLabel })}</p>

        {editing ? null : (
          <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className={`${labelClass} mb-2`}>{e("how")}</legend>
            <div className="flex flex-wrap gap-2">
              {(["quick", "food"] as const).map((item) => (
                <label
                  key={item}
                  className="inline-flex min-h-11 cursor-pointer items-center rounded-full border-2 border-royal px-5 text-base font-semibold text-royal has-checked:bg-navy has-checked:text-surface has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-royal">
                  <input type="radio" name="mode" value={item} checked={mode === item} onChange={() => changeMode(item)} autoComplete="off" aria-describedby={statusId} className="sr-only" />
                  {item === "quick" ? e("modeQuick") : e("modeFood")}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <Field label={e("meal")} error={message("meal")}>
          {(control) => (
            <select {...control} name="meal" value={mealValue} onChange={(event) => setMealValue(event.target.value as Meal)} className={selectClass}>
              {MEALS.map((item) => (
                <option key={item} value={item}>
                  {t(`meals.${item}`)}
                </option>
              ))}
            </select>
          )}
        </Field>

        {mode === "food" && !editing ? (
          foods.length === 0 ? (
            <div className="flex flex-col gap-2">
              <p className="text-base text-ink">{e("noFoods")}</p>
              <TextLink href="/app/nutrition/foods">{e("goToFoods")}</TextLink>
            </div>
          ) : (
            <Field label={e("food")} error={message("food")}>
              {(control) => (
                <select {...control} name="foodId" value={foodId} onChange={(event) => chooseFood(event.target.value)} className={selectClass}>
                  <option value="">{e("foodChoose")}</option>
                  {foods.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )
        ) : (
          <Field label={e("name")} help={e("nameHelp")} error={message("name")}>
            {(control) => <input {...control} name="name" type="text" autoComplete="off" maxLength={FOOD_LIMITS.nameMax} value={name} onChange={(event) => setName(event.target.value)} className={inputClass} />}
          </Field>
        )}

        <fieldset className="flex min-w-0 flex-col gap-4">
          <legend className={`${labelClass} mb-2`}>{e("amountGroup")}</legend>
          <div className="grid grid-cols-1 items-start gap-4 min-[480px]:grid-cols-2">
            <Field label={e("amount")} error={message("amount")}>
              {(control) => <input {...control} name="amount" type="text" inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} className={inputClass} />}
            </Field>
            <Field label={e("unit")} error={message("unit")}>
              {(control) => (
                <select {...control} name="unit" value={unit} onChange={(event) => setUnit(event.target.value as EntryUnit)} className={selectClass}>
                  {shownUnits.map((item) => (
                    <option key={item} value={item} disabled={!allowedUnits.includes(item)}>
                      {unitLabel(item)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          {unit === "portion" && food ? (
            <Field label={e("portion")} help={e("portionHelp")} error={message("portion")}>
              {(control) => (
                <select {...control} name="portionId" value={portionId} onChange={(event) => setPortionId(event.target.value)} className={selectClass}>
                  <option value="">{e("portionChoose")}</option>
                  {food.portions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {t("foods.portionItem", { label: item.label, grams: formatPlain(item.grams, locale) })}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : (
            <p className={helpClass}>{mode === "food" && !editing ? e("portionHelp") : e("unitHelp")}</p>
          )}
          <div aria-live="polite" className="empty:hidden">
            {willLog ? <p className="text-base text-ink">{willLog}</p> : null}
          </div>
        </fieldset>

        {visibleFields.length > 0 ? (
          <fieldset className="flex min-w-0 flex-col gap-4">
            <legend className={`${labelClass} mb-2`}>{e("numbers")}</legend>
            <p className={helpClass}>{food ? e("numbersCopied") : e("numbersHelp")}</p>
            <div className="grid grid-cols-1 items-start gap-4 min-[480px]:grid-cols-2">
              {visibleFields.map((field) => (
                <Field key={field.name} label={t(`fields.${field.name}`)} error={message(field.name, field.max)}>
                  {(control) => (
                    <input
                      {...control}
                      name={field.name}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={shownValue(field)}
                      onChange={(event) => setTyped((current) => ({ ...current, [field.name]: event.target.value }))}
                      className={inputClass}
                    />
                  )}
                </Field>
              ))}
            </div>
          </fieldset>
        ) : null}

        {fieldErrors.day ? <FormMessage tone="error">{errors("day_window")}</FormMessage> : null}
        <div id={statusId} aria-live="polite" className="empty:hidden">
          {state.error ? <FormMessage tone="error">{formText(errors, state.error)}</FormMessage> : null}
        </div>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={pending} aria-describedby={statusId} className="disabled:opacity-60 max-sm:w-full">
            {editing ? t("saveEdit") : e("save")}
          </Button>
          <Button variant="secondary" onClick={onClose} className="max-sm:w-full">
            {t("cancel")}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
