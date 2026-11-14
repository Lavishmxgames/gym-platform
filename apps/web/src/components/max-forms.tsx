"use client";

import { displayWeight, estimateOneRepMaxKg, formatWeight, MAX_ESTIMATE_REPS, resolveBarLoad, toKg, type WeightMode, type WeightUnit } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { addMaxAction, saveEstimateAction, type MaxState } from "@/app/actions/maxes";
import { BarSelector, BarSummary } from "@/components/bar-selector";
import type { BarOption, ExerciseOption } from "@/components/set-form";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, helpClass, inputClass, selectClass } from "@/components/ui/field";
import { panelClass, panelTitleClass } from "@/components/ui/panel";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { WeightField } from "@/components/weight-field";

type Props = { exercises: ExerciseOption[]; bars: BarOption[]; unit: WeightUnit; today: string };

function Messages({ state, id }: { state: MaxState; id: string }) {
  const t = useTranslations("Maxes");
  return (
    <div id={id} aria-live="polite" className="min-h-6 text-base">
      {state.error ? (
        <FormMessage tone="error" size="base">
          {t(`errors.${state.error}`)}
        </FormMessage>
      ) : null}
      {state.saved && !state.error ? (
        <FormMessage tone="success" size="base">
          {t("saved")}
        </FormMessage>
      ) : null}
    </div>
  );
}

function ExerciseSelect({ exercises, value, onChange }: { exercises: ExerciseOption[]; value: string; onChange: (id: string) => void }) {
  const t = useTranslations("Log");
  const categories = [...new Set(exercises.map((exercise) => exercise.category))];
  return (
    <Field label={t("exercise")}>
      {(control) => (
        <select {...control} name="exerciseId" value={value} onChange={(event) => onChange(event.target.value)} className={selectClass}>
          {categories.map((category) => (
            <optgroup key={category} label={t(`categories.${category}`)}>
              {exercises
                .filter((exercise) => exercise.category === category)
                .map((exercise) => (
                  <option key={exercise.id} value={exercise.id}>
                    {exercise.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      )}
    </Field>
  );
}

export function MaxForms({ exercises, bars, unit, today }: Props) {
  const t = useTranslations("Maxes");
  const log = useTranslations("Log");
  const addStatusId = useId();
  const estimateStatusId = useId();
  const hintId = useId();
  const summaryId = useId();
  const modeHelpId = useId();
  const bar = useTranslations("BarSelector");
  const [mode, setMode] = useState<WeightMode>("total");
  const [addExercise, setAddExercise] = useState(exercises[0]?.id ?? "");
  const [barId, setBarId] = useState(exercises[0]?.defaultBarId ?? "");
  const [addWeight, setAddWeight] = useState("");
  const [estimateExercise, setEstimateExercise] = useState(exercises[0]?.id ?? "");
  const [estimateWeight, setEstimateWeight] = useState("");
  const [estimateReps, setEstimateReps] = useState("");
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(unit);
  const [estimateUnit, setEstimateUnit] = useState<WeightUnit>(unit);
  // After a save the number is cleared, so a second save needs a new number and the saved message is not a doubt
  const [addState, addAction, addPending] = useActionState<MaxState, FormData>(async (previous, formData) => {
    const result = await addMaxAction(previous, formData);
    if (result.saved) setAddWeight("");
    return result;
  }, {});
  const [estimateState, estimateAction, estimatePending] = useActionState<MaxState, FormData>(async (previous, formData) => {
    const result = await saveEstimateAction(previous, formData);
    if (result.saved) {
      setEstimateWeight("");
      setEstimateReps("");
    }
    return result;
  }, {});
  const addGuard = useGuardedSubmit(addAction);
  const estimateGuard = useGuardedSubmit(estimateAction);

  const addBar = bars.find((candidate) => candidate.id === barId) ?? null;
  const addNumber = Number(addWeight);
  const addRefused =
    addWeight.trim() !== "" && Number.isFinite(addNumber) && !resolveBarLoad({ typed: addNumber, unit: weightUnit, mode, barKg: addBar ? addBar.weightKg : null }).ok;

  const typed = Number(estimateWeight);
  const reps = Number(estimateReps);
  const estimateKg =
    estimateWeight.trim() !== "" && estimateReps.trim() !== "" && Number.isFinite(typed) && typed > 0
      ? estimateOneRepMaxKg(toKg(typed, estimateUnit), reps)
      : null;

  return (
    <div className="flex flex-col gap-6">
      <form method="post" onSubmit={addGuard.onSubmit} className={panelClass} noValidate>
        <h2 className={panelTitleClass}>{t("addTitle")}</h2>
        <ExerciseSelect
          exercises={exercises}
          value={addExercise}
          onChange={(id) => {
            setAddExercise(id);
            setBarId(exercises.find((exercise) => exercise.id === id)?.defaultBarId ?? "");
          }}
        />
        <BarSelector bars={bars} unit={weightUnit} mode={mode} onModeChange={setMode} barId={barId} onBarChange={setBarId} helpId={modeHelpId} />
        <WeightField
          value={addWeight}
          onValueChange={setAddWeight}
          unit={weightUnit}
          onUnitChange={setWeightUnit}
          describedBy={`${summaryId} ${addStatusId}`}
          invalid={Boolean(addState.error) || addRefused}
          label={mode === "plates" ? bar("weightPlates") : bar("weightTotal")}
        />
        <BarSummary id={summaryId} typed={addWeight} unit={weightUnit} mode={mode} bars={bars} barId={barId} />
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field label={t("date")}>
            {(control) => <input {...control} name="measuredOn" autoComplete="off" type="date" max={today} defaultValue={today} required className={inputClass} />}
          </Field>
          <Field label={t("source")}>
            {(control) => (
              <select {...control} name="source" defaultValue="test" className={selectClass}>
                <option value="test">{t("sources.test")}</option>
                <option value="manual">{t("sources.manual")}</option>
              </select>
            )}
          </Field>
        </div>
        <Messages state={addState} id={addStatusId} />
        <Button type="submit" size="lg" disabled={addPending || !addGuard.ready} className="w-full disabled:opacity-60 sm:w-auto">
          {t("add")}
        </Button>
      </form>

      <form method="post" onSubmit={estimateGuard.onSubmit} className={panelClass} noValidate>
        <h2 className={panelTitleClass}>{t("estimateTitle")}</h2>
        <p className={helpClass}>{t("estimateHelp", { max: MAX_ESTIMATE_REPS })}</p>
        <ExerciseSelect exercises={exercises} value={estimateExercise} onChange={setEstimateExercise} />
        <WeightField
          value={estimateWeight}
          onValueChange={setEstimateWeight}
          unit={estimateUnit}
          onUnitChange={setEstimateUnit}
          describedBy={estimateStatusId}
          invalid={Boolean(estimateState.error)}
        />
        <Field label={log("reps")} describedBy={estimateStatusId} className="sm:max-w-xs">
          {(control) => (
            <input
              {...control}
              name="reps"
              autoComplete="off"
              aria-invalid={estimateState.error ? true : undefined}
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_ESTIMATE_REPS}
              step={1}
              required
              value={estimateReps}
              onChange={(event) => setEstimateReps(event.target.value)}
              className={inputClass}
            />
          )}
        </Field>
        <p aria-live="polite" className="min-h-6 text-base font-semibold text-ink">
          {estimateKg !== null ? t("estimateResult", { weight: formatWeight(displayWeight(estimateKg, estimateUnit), estimateUnit) }) : null}
        </p>
        <Messages state={estimateState} id={estimateStatusId} />
        {/* Visible, so nobody has to guess why the button does nothing. It is linked to the button while it is disabled */}
        <p id={hintId} className={helpClass}>
          {estimateKg === null ? t("estimateDisabledHint", { max: MAX_ESTIMATE_REPS }) : null}
        </p>
        <Button
          type="submit"
          size="lg"
          variant="secondary"
          disabled={estimatePending || estimateKg === null || !estimateGuard.ready}
          aria-describedby={estimateKg === null ? hintId : undefined}
          className="w-full disabled:opacity-60 sm:w-auto"
        >
          {t("saveEstimate")}
        </Button>
      </form>
    </div>
  );
}
