"use client";

import { displayBarWeight, formatWeight, type WeightUnit } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { correctMaxAction, type MaxState } from "@/app/actions/maxes";
import type { BarOption } from "@/components/set-form";
import { useBarName } from "@/components/bar-selector";
import { announceMax } from "@/components/max-announcer";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, helpClass, inputClass, selectClass } from "@/components/ui/field";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { WeightField } from "@/components/weight-field";

type Props = {
  /** The row that is replaced. It is never edited. */
  correctsId: string;
  bars: BarOption[];
  /** What the row holds now, as the person typed it, so the form starts from it. */
  initial: { value: string; unit: WeightUnit; barId: string; day: string; source: "test" | "manual" };
  today: string;
  /** Unit of the person, to write the bar weights. */
  unit: WeightUnit;
};

/**
 * Correction of a saved max. It saves a new row that replaces the wrong one, the wrong one stays in the history.
 * The exercise is not asked, it is the one of the row that is corrected.
 */
export function MaxCorrectionForm({ correctsId, bars, initial, today }: Props) {
  const t = useTranslations("Maxes");
  const log = useTranslations("Log");
  const statusId = useId();
  const [state, action, pending] = useActionState<MaxState, FormData>(async (previous, formData) => {
    const result = await correctMaxAction(previous, formData);
    if (result.saved) announceMax(t("corrected"));
    return result;
  }, {});
  const guard = useGuardedSubmit(action);
  const [value, setValue] = useState(initial.value);
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(initial.unit);
  const [barId, setBarId] = useState(initial.barId);
  const barName = useBarName();

  return (
    <form method="post" onSubmit={guard.onSubmit} className="mt-3 flex flex-col gap-5 border-t border-gray/25 pt-5 sm:rounded-2xl sm:border-t-0 sm:bg-stone sm:p-5" noValidate>
      <p className={helpClass}>{t("correctHelp")}</p>
      <input type="hidden" name="correctsId" value={correctsId} />
      <Field label={log("bar")} help={t("barHelp")}>
        {(control) => (
          <select {...control} name="barId" value={barId} onChange={(event) => setBarId(event.target.value)} className={selectClass}>
            <option value="">{t("noBar")}</option>
            {bars.map((option) => (
              <option key={option.id} value={option.id}>
                {barName(option.name)} ({formatWeight(displayBarWeight(option.weightKg, weightUnit), weightUnit)})
              </option>
            ))}
          </select>
        )}
      </Field>
      <WeightField value={value} onValueChange={setValue} unit={weightUnit} onUnitChange={setWeightUnit} describedBy={statusId} invalid={Boolean(state.error)} />
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Field label={t("date")} help={t("correctDateHint")}>
          {(control) => <input {...control} name="measuredOn" autoComplete="off" type="date" max={today} defaultValue={initial.day} required className={inputClass} />}
        </Field>
        <Field label={t("source")}>
          {(control) => (
            <select {...control} name="source" defaultValue={initial.source} className={selectClass}>
              <option value="test">{t("sources.test")}</option>
              <option value="manual">{t("sources.manual")}</option>
            </select>
          )}
        </Field>
      </div>
      <div id={statusId} aria-live="polite" className="min-h-6 text-base">
        {state.error ? (
          <FormMessage tone="error" size="base">
            {t(`errors.${state.error}`)}
          </FormMessage>
        ) : null}
        {state.saved && !state.error ? (
          <FormMessage tone="success" size="base">
            {t("corrected")}
          </FormMessage>
        ) : null}
      </div>
      <Button type="submit" disabled={pending || !guard.ready} className="w-full disabled:opacity-60 sm:w-auto">
        {t("saveCorrection")}
      </Button>
    </form>
  );
}
