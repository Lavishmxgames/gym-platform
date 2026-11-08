"use client";

import { type WeightUnit } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { saveWeeklyWeightAction, type WeightState } from "@/app/actions/check-in";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { WeightField } from "@/components/weight-field";

type Props = {
  /** The unit of the profile, the person can change it for one entry and it is always stored in kg */
  unit: WeightUnit;
  /** No weight in the last 7 days. A calm reminder is shown, never a warning and never when it is false */
  reminderDue: boolean;
  /** The last weight, already written in the unit of the profile, or null when there is none */
  lastWeight: { text: string; day: string } | null;
};

/**
 * The weekly weight, entered from the check-in screen and stored in body_metrics. It is its own small form so it can
 * be sent without a check-in. Like the other forms it is sent from a handler and stays disabled until React hydrates,
 * so a native submit can never be a GET with the weight in the address.
 */
export function WeeklyWeightForm({ unit, reminderDue, lastWeight }: Props) {
  const t = useTranslations("CheckIn.weight");
  const statusId = useId();
  const [value, setValue] = useState("");
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(unit);
  const [state, action, pending] = useActionState<WeightState, FormData>(async (previous, formData) => {
    const result = await saveWeeklyWeightAction(previous, formData);
    if (result.saved) setValue("");
    return result;
  }, {});
  const guard = useGuardedSubmit(action);

  return (
    <section aria-labelledby="weight-title" className="flex flex-col gap-3">
      <h2 id="weight-title" className="text-lg font-medium">
        {t("title")}
      </h2>
      {reminderDue && !state.saved ? (
        <p role="note" className="rounded border border-neutral-400 bg-neutral-50 px-3 py-2 text-sm">
          {t("reminder")}
        </p>
      ) : null}
      {lastWeight ? <p className="text-sm text-neutral-600">{t("last", { weight: lastWeight.text, day: lastWeight.day })}</p> : null}
      <form method="post" onSubmit={guard.onSubmit} className="flex flex-col gap-3" noValidate>
        <WeightField value={value} onValueChange={setValue} unit={weightUnit} onUnitChange={setWeightUnit} describedBy={statusId} invalid={Boolean(state.error)} label={t("field")} max={weightUnit === "kg" ? 500 : 1102} />
        <p className="text-xs text-neutral-600">{t("help")}</p>
        <div id={statusId} role="status" className="min-h-5 text-sm">
          {state.error ? <p className="text-red-800">{t(`errors.${state.error}`)}</p> : null}
          {state.saved && !state.error ? <p className="text-green-800">{t("saved")}</p> : null}
        </div>
        <button type="submit" disabled={pending || !guard.ready} className="min-h-11 rounded bg-neutral-900 px-4 py-3 text-white disabled:opacity-60">
          {t("save")}
        </button>
      </form>
    </section>
  );
}
