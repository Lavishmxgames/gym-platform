"use client";

import { WATER_UNITS, type EntryUnit } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { addWaterAction, type LogFieldError, type LogState } from "@/app/actions/nutrition-log";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, helpClass, inputClass, selectClass } from "@/components/ui/field";
import { Sheet } from "./sheet";

type Translator = ReturnType<typeof useTranslations>;

function fieldText(t: Translator, field: string, code: LogFieldError): string {
  if (code === "number") return t("amount_number");
  if (code === "range") return t("amount_range");
  return t(code);
}

/**
 * Add one amount of water (screen 8): a free amount with ml, fl oz or a cup of liquid. No quick amount chips and no hide flag (ADR 0029, owner
 * decision 6): water is a plain fact, with no bar and no verdict. Each addition is its own row so one can be removed. The typed text stays after an error.
 */
export function WaterSheet({ day, dayLabel, onClose }: { day: string; dayLabel: string; onClose: () => void }) {
  const t = useTranslations("Nutrition");
  const w = useTranslations("Nutrition.water");
  const e = useTranslations("Nutrition.entry");
  const errors = useTranslations("Nutrition.errors");
  const [state, formAction, pending] = useActionState<LogState, FormData>(addWaterAction, {});
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<EntryUnit>("ml");
  const statusId = useId();
  const fieldErrors = state.fieldErrors ?? {};

  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && !pending && !state.error && !state.fieldErrors) onClose();
    wasPending.current = pending;
  }, [pending, state, onClose]);

  const problem = (field: string) => (fieldErrors[field] ? fieldText(errors, field, fieldErrors[field] as LogFieldError) : undefined);
  const formError = state.error ? (state.error === "limit_reached" ? errors("limit_water") : errors(state.error)) : null;

  return (
    <Sheet title={w("sheetTitle")} onClose={onClose}>
      <form action={formAction} className="flex flex-col gap-5" noValidate>
        <input type="hidden" name="day" value={day} />
        <p className={helpClass}>{e("dayLine", { day: dayLabel })}</p>
        <div className="grid grid-cols-1 items-start gap-4 min-[480px]:grid-cols-2">
          <Field label={w("amount")} error={problem("amount")}>
            {(control) => <input {...control} name="amount" type="text" inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} className={inputClass} />}
          </Field>
          <Field label={w("unit")} error={problem("unit")}>
            {(control) => (
              <select {...control} name="unit" value={unit} onChange={(event) => setUnit(event.target.value as EntryUnit)} className={selectClass}>
                {WATER_UNITS.map((item) => (
                  <option key={item} value={item}>
                    {t(`units.${item}`)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <p className={helpClass}>{w("help")}</p>
        {fieldErrors.day ? <FormMessage tone="error">{errors("day_window")}</FormMessage> : null}
        <div id={statusId} aria-live="polite" className="empty:hidden">
          {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
        </div>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={pending} aria-describedby={statusId} className="disabled:opacity-60 max-sm:w-full">
            {w("save")}
          </Button>
          <Button variant="secondary" onClick={onClose} className="max-sm:w-full">
            {t("cancel")}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
