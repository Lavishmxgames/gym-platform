"use client";

import { displayWeight, estimateOneRepMaxKg, formatWeight, MAX_ESTIMATE_REPS, toKg, type WeightUnit } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { addMaxAction, saveEstimateAction, type MaxState } from "@/app/actions/maxes";
import type { BarOption, ExerciseOption } from "@/components/set-form";

type Props = { exercises: ExerciseOption[]; bars: BarOption[]; unit: WeightUnit; today: string };

const field = "min-h-11 min-w-0 rounded border border-neutral-500 px-3 py-2 text-base";

function Messages({ state, id }: { state: MaxState; id: string }) {
  const t = useTranslations("Maxes");
  return (
    <div id={id} aria-live="polite" className="min-h-5 text-sm">
      {state.error ? <p className="text-red-700">{t(`errors.${state.error}`)}</p> : null}
      {state.saved && !state.error ? <p className="text-green-800">{t("saved")}</p> : null}
    </div>
  );
}

function ExerciseSelect({ exercises, value, onChange }: { exercises: ExerciseOption[]; value: string; onChange: (id: string) => void }) {
  const t = useTranslations("Log");
  const categories = [...new Set(exercises.map((exercise) => exercise.category))];
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span>{t("exercise")}</span>
      <select name="exerciseId" value={value} onChange={(event) => onChange(event.target.value)} className={field}>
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
    </label>
  );
}

export function MaxForms({ exercises, bars, unit, today }: Props) {
  const t = useTranslations("Maxes");
  const log = useTranslations("Log");
  const addStatusId = useId();
  const estimateStatusId = useId();
  const [addState, addAction, addPending] = useActionState<MaxState, FormData>(addMaxAction, {});
  const [estimateState, estimateAction, estimatePending] = useActionState<MaxState, FormData>(saveEstimateAction, {});
  const [addExercise, setAddExercise] = useState(exercises[0]?.id ?? "");
  const [barId, setBarId] = useState(exercises[0]?.defaultBarId ?? "");
  const [estimateExercise, setEstimateExercise] = useState(exercises[0]?.id ?? "");
  const [estimateWeight, setEstimateWeight] = useState("");
  const [estimateReps, setEstimateReps] = useState("");
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(unit);

  const typed = Number(estimateWeight);
  const reps = Number(estimateReps);
  const estimateKg =
    estimateWeight.trim() !== "" && estimateReps.trim() !== "" && Number.isFinite(typed) && typed > 0
      ? estimateOneRepMaxKg(toKg(typed, weightUnit), reps)
      : null;

  return (
    <div className="flex flex-col gap-8">
      <form action={addAction} className="flex flex-col gap-4" noValidate>
        <h2 className="text-lg font-medium">{t("addTitle")}</h2>
        <ExerciseSelect
          exercises={exercises}
          value={addExercise}
          onChange={(id) => {
            setAddExercise(id);
            setBarId(exercises.find((exercise) => exercise.id === id)?.defaultBarId ?? "");
          }}
        />
        <label className="flex flex-col gap-1 text-sm">
          <span>{log("bar")}</span>
          <select name="barId" value={barId} onChange={(event) => setBarId(event.target.value)} className={field}>
            <option value="">{log("noBar")}</option>
            {bars.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name} ({formatWeight(displayWeight(option.weightKg, weightUnit), weightUnit)})
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span>{log("weight")}</span>
            <input name="weightValue" autoComplete="off" aria-describedby={addStatusId} aria-invalid={addState.error ? true : undefined} type="number" inputMode="decimal" min={0} max={2000} step="any" required className={field} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span>{log("unit")}</span>
            <select name="weightUnit" value={weightUnit} onChange={(event) => setWeightUnit(event.target.value as WeightUnit)} className={field}>
              <option value="kg">kg</option>
              <option value="lb">lb</option>
            </select>
          </label>
        </div>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span>{t("date")}</span>
            <input name="measuredOn" autoComplete="off" type="date" max={today} defaultValue={today} required className={field} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span>{t("source")}</span>
            <select name="source" defaultValue="test" className={field}>
              <option value="test">{t("sources.test")}</option>
              <option value="manual">{t("sources.manual")}</option>
            </select>
          </label>
        </div>
        <Messages state={addState} id={addStatusId} />
        <button type="submit" disabled={addPending} className="min-h-11 rounded bg-neutral-900 px-4 py-2 text-white disabled:opacity-60">
          {t("add")}
        </button>
      </form>

      <form action={estimateAction} className="flex flex-col gap-4" noValidate>
        <h2 className="text-lg font-medium">{t("estimateTitle")}</h2>
        <p className="text-sm text-neutral-600">{t("estimateHelp", { max: MAX_ESTIMATE_REPS })}</p>
        <ExerciseSelect exercises={exercises} value={estimateExercise} onChange={setEstimateExercise} />
        <input type="hidden" name="weightUnit" value={weightUnit} />
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span>
              {log("weight")} ({weightUnit})
            </span>
            <input
              name="weightValue" autoComplete="off"
              aria-describedby={estimateStatusId}
              aria-invalid={estimateState.error ? true : undefined}
              type="number"
              inputMode="decimal"
              min={0}
              max={2000}
              step="any"
              required
              value={estimateWeight}
              onChange={(event) => setEstimateWeight(event.target.value)}
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span>{log("reps")}</span>
            <input
              name="reps" autoComplete="off"
              aria-describedby={estimateStatusId}
              aria-invalid={estimateState.error ? true : undefined}
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_ESTIMATE_REPS}
              step={1}
              required
              value={estimateReps}
              onChange={(event) => setEstimateReps(event.target.value)}
              className={field}
            />
          </label>
        </div>
        <p aria-live="polite" className="min-h-5 text-sm text-neutral-600">
          {estimateKg !== null ? t("estimateResult", { weight: formatWeight(displayWeight(estimateKg, weightUnit), weightUnit) }) : null}
        </p>
        <Messages state={estimateState} id={estimateStatusId} />
        <button type="submit" disabled={estimatePending || estimateKg === null} className="min-h-11 rounded border border-neutral-900 px-4 py-2 disabled:opacity-60">
          {t("saveEstimate")}
        </button>
      </form>
    </div>
  );
}
