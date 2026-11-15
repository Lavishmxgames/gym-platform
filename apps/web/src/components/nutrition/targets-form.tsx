"use client";

import { parseTargetNumber, type TargetVisibility } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { saveTargetGroupAction, type TargetsState } from "@/app/actions/nutrition-targets";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, helpClass, inputClass, labelClass, selectClass } from "@/components/ui/field";
import { InfoIcon } from "@/components/ui/icons";
import { panelClass, panelTintClass, panelTitleClass } from "@/components/ui/panel";
import { weekdayName } from "@/lib/format";
import { LowTargetNote } from "./low-target-note";
import { ValueFields } from "./value-fields";

const MAX_DAY_ROWS = 7;

type Props = { today: string; lastDay: string; visible: TargetVisibility };

/**
 * The form of a NEW group of targets (s4). A start day (today by default, up to today plus 366 days), an every-day row and, if the person wants,
 * rows for single weekdays. Every number is optional, at least one is needed. It shows the neutral line that a new group replaces the previous
 * one completely. The values are kept in the state of the form, so after an error what was typed is still there (a form action resets the
 * uncontrolled fields). A hidden value has no field. One filled button: save.
 */
export function TargetsForm({ today, lastDay, visible }: Props) {
  const t = useTranslations("Nutrition");
  const errorText = useTranslations("Nutrition.errors");
  const locale = useLocale();
  const [state, formAction, pending] = useActionState<TargetsState, FormData>(saveTargetGroupAction, {});
  const [validFrom, setValidFrom] = useState(today);
  const [values, setValues] = useState<Record<string, string>>({});
  // The keys of the extra weekday rows that are open. A key is 0 to 6 and it is part of the field names, so a removed row frees its key
  const [dayKeys, setDayKeys] = useState<number[]>([]);
  const statusId = useId();
  const errors = state.fieldErrors;
  const set = (name: string, value: string) => setValues((current) => ({ ...current, [name]: value }));

  const addDay = () => setDayKeys((keys) => (keys.length >= MAX_DAY_ROWS ? keys : [...keys, Array.from({ length: MAX_DAY_ROWS }, (_, index) => index).find((index) => !keys.includes(index)) ?? 0]));
  const removeDay = (key: number) => {
    setDayKeys((keys) => keys.filter((k) => k !== key));
    setValues((current) => Object.fromEntries(Object.entries(current).filter(([name]) => !name.startsWith(`day_${key}_`))));
  };

  const firstKcal = parseTargetNumber(values.all_kcal ?? "");

  return (
    <form action={formAction} className={panelClass} noValidate aria-labelledby="nutrition-new-title">
      <div className="flex flex-col gap-2">
        <h2 id="nutrition-new-title" className={panelTitleClass}>
          {t("newGroupTitle")}
        </h2>
        <p className={helpClass}>{t("newGroupHelp")}</p>
      </div>

      <Field label={t("validFrom")} help={t("validFromHelp")} error={errors?.validFrom ? errorText(errors.validFrom) : undefined}>
        {(control) => <input {...control} name="validFrom" type="date" autoComplete="off" value={validFrom} min={today} max={lastDay} onChange={(event) => setValidFrom(event.target.value)} className={inputClass} />}
      </Field>

      <fieldset className="flex min-w-0 flex-col gap-4">
        <legend className={`${labelClass} mb-3`}>{t("everyDay")}</legend>
        <ValueFields prefix="all_" visible={visible} values={values} onChange={set} errors={errors} />
      </fieldset>

      <div className="flex flex-col gap-2 border-t border-gray/25 pt-5">
        <h3 className="text-base font-semibold text-royal">{t("weekdayAdjustTitle")}</h3>
        <p className={helpClass}>{t("weekdayAdjustHelp")}</p>
      </div>

      {dayKeys.map((key) => (
        <div key={key} role="group" aria-label={t("weekdayAdjustTitle")} className="flex min-w-0 flex-col gap-4 rounded-2xl border border-gray/25 p-4">
          <Field label={t("weekdayLabel")} error={errors?.[`day_${key}_weekday`] ? errorText(errors[`day_${key}_weekday`] ?? "invalid_input") : undefined}>
            {(control) => (
              <select {...control} name={`day_${key}_weekday`} value={values[`day_${key}_weekday`] ?? ""} onChange={(event) => set(`day_${key}_weekday`, event.target.value)} className={selectClass}>
                <option value="">{t("weekdayPlaceholder")}</option>
                {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                  <option key={day} value={day}>
                    {weekdayName(day, locale)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <ValueFields prefix={`day_${key}_`} visible={visible} values={values} onChange={set} errors={errors} />
          {errors?.[`day_${key}_form`] ? <FormMessage tone="error">{errorText(errors[`day_${key}_form`] ?? "empty")}</FormMessage> : null}
          <Button variant="secondary" onClick={() => removeDay(key)} className="self-start">
            {t("removeDay")}
          </Button>
        </div>
      ))}

      {dayKeys.length < MAX_DAY_ROWS ? (
        <Button variant="secondary" onClick={addDay} className="self-start">
          {t("addDay")}
        </Button>
      ) : null}

      {errors?.form ? <FormMessage tone="error" role="alert">{errorText(errors.form)}</FormMessage> : null}

      {/* The slot of the pilot gate: draws nothing until the health reviewer decides the threshold and the text */}
      <LowTargetNote kcal={firstKcal !== null && !Number.isNaN(firstKcal) ? firstKcal : null} />

      <p className={`${panelTintClass} flex-row items-start gap-3 text-base`}>
        <InfoIcon className="mt-1 shrink-0" />
        <span>{t("replaceNote")}</span>
      </p>

      <div id={statusId} aria-live="polite" className="empty:hidden">
        {state.error ? <FormMessage tone="error">{errorText(state.error)}</FormMessage> : null}
      </div>
      <Button type="submit" disabled={pending} aria-describedby={statusId} className="disabled:opacity-60 sm:self-start max-sm:w-full">
        {t("saveTargets")}
      </Button>
    </form>
  );
}
