"use client";

import { displayWeight, formatWeight, type WeightUnit } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { correctMaxAction, type MaxState } from "@/app/actions/maxes";
import type { BarOption } from "@/components/set-form";
import { announceMax } from "@/components/max-announcer";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { WeightField } from "@/components/weight-field";

const field = "min-h-11 min-w-0 rounded border border-neutral-500 px-3 py-2 text-base";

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
export function MaxCorrectionForm({ correctsId, bars, initial, today, unit }: Props) {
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

  return (
    <form method="post" onSubmit={guard.onSubmit} className="mt-2 flex flex-col gap-3 rounded border border-neutral-200 p-3" noValidate>
      <p className="text-xs text-neutral-600">{t("correctHelp")}</p>
      <input type="hidden" name="correctsId" value={correctsId} />
      <label className="flex flex-col gap-1 text-sm">
        <span>{log("bar")}</span>
        <select name="barId" value={barId} onChange={(event) => setBarId(event.target.value)} className={field}>
          <option value="">{log("noBar")}</option>
          {bars.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name} ({formatWeight(displayWeight(option.weightKg, unit), unit)})
            </option>
          ))}
        </select>
      </label>
      <WeightField value={value} onValueChange={setValue} unit={weightUnit} onUnitChange={setWeightUnit} describedBy={statusId} invalid={Boolean(state.error)} />
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span>{t("date")}</span>
          <input name="measuredOn" autoComplete="off" type="date" max={today} defaultValue={initial.day} required className={field} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span>{t("source")}</span>
          <select name="source" defaultValue={initial.source} className={field}>
            <option value="test">{t("sources.test")}</option>
            <option value="manual">{t("sources.manual")}</option>
          </select>
        </label>
      </div>
      <p className="text-xs text-neutral-600">{t("correctDateHint")}</p>
      <div id={statusId} aria-live="polite" className="min-h-5 text-sm">
        {state.error ? <p className="text-red-700">{t(`errors.${state.error}`)}</p> : null}
        {state.saved && !state.error ? <p className="text-green-800">{t("corrected")}</p> : null}
      </div>
      <button type="submit" disabled={pending || !guard.ready} className="min-h-11 rounded bg-neutral-900 px-4 py-2 text-white disabled:opacity-60">
        {t("saveCorrection")}
      </button>
    </form>
  );
}
