"use client";

import { displayWeight, formatWeight, fromKg, MEASURE_CEILING, plateLoadPerSideKg, toKg, type PrescriptionMeasure, type WeightUnit } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { addSetAction, type SetState } from "@/app/actions/workouts";
import { useGuardedSubmit } from "@/components/use-guarded-submit";

export type ExerciseOption = { id: string; name: string; category: string; defaultBarId: string | null };
export type BarOption = { id: string; name: string; weightKg: number };

/**
 * A prescription line the set answers. The values here are only the starting point of the form: the person
 * confirms or changes them, and only what they send is stored, together with the link to the line.
 */
export type PlannedLineOption = {
  id: string;
  exerciseId: string;
  measure: PrescriptionMeasure;
  /** Reps, seconds or meters to start from, in the measure of the line */
  suggestedReps: number | null;
  /** In the unit of the person */
  suggestedWeight: number | null;
  /** A bodyweight line, or one added to the body weight, can be saved without a weight (blank or zero) */
  weightOptional: boolean;
  /** Bar to start from, empty when the load rule of the line does not use one */
  barId: string;
};

type Props = {
  workoutLogId: string;
  exercises: ExerciseOption[];
  bars: BarOption[];
  unit: WeightUnit;
  line?: PlannedLineOption;
};

export function SetForm({ workoutLogId, exercises, bars, unit, line }: Props) {
  const t = useTranslations("Log");
  const [state, formAction, pending] = useActionState<SetState, FormData>(addSetAction, {});
  const guard = useGuardedSubmit(formAction);
  const statusId = useId();
  const [exerciseId, setExerciseId] = useState(line?.exerciseId ?? exercises[0]?.id ?? "");
  const [barId, setBarId] = useState(line ? line.barId : (exercises[0]?.defaultBarId ?? ""));
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(unit);
  const [weight, setWeight] = useState(line?.suggestedWeight != null ? String(line.suggestedWeight) : "");
  const measure: PrescriptionMeasure = line?.measure ?? "reps";

  const bar = bars.find((candidate) => candidate.id === barId) ?? null;
  const typed = Number(weight);
  const totalKg = weight.trim() !== "" && Number.isFinite(typed) && typed > 0 ? toKg(typed, weightUnit) : null;
  const plates = bar && totalKg !== null && totalKg >= bar.weightKg ? plateLoadPerSideKg(totalKg, bar.weightKg) : null;
  const belowBar = bar !== null && totalKg !== null && totalKg < bar.weightKg;

  const categories = [...new Set(exercises.map((exercise) => exercise.category))];
  const field = "min-h-11 min-w-0 rounded border border-neutral-500 px-3 py-2 text-base";

  function chooseExercise(id: string) {
    setExerciseId(id);
    // Each exercise brings its usual bar, the person can still change it
    setBarId(exercises.find((exercise) => exercise.id === id)?.defaultBarId ?? "");
  }

  return (
    <form method="post" onSubmit={guard.onSubmit} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="workoutLogId" value={workoutLogId} />
      {line ? (
        <>
          <input type="hidden" name="exerciseId" value={line.exerciseId} />
          <input type="hidden" name="workoutExerciseId" value={line.id} />
          <input type="hidden" name="measure" value={line.measure} />
        </>
      ) : null}

      {line ? null : (
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("exercise")}</span>
        <select name="exerciseId" value={exerciseId} onChange={(event) => chooseExercise(event.target.value)} className={field}>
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
      )}

      <label className="flex flex-col gap-1 text-sm">
        <span>{t("bar")}</span>
        <select name="barId" value={barId} onChange={(event) => setBarId(event.target.value)} className={field}>
          <option value="">{t("noBar")}</option>
          {bars.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name} ({formatWeight(displayWeight(option.weightKg, weightUnit), weightUnit)})
            </option>
          ))}
        </select>
      </label>

      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm">
          <span>{t(`measures.${measure}`)}</span>
          <input
            name="reps" aria-describedby={statusId} aria-invalid={state.error || belowBar ? true : undefined} autoComplete="off"
            type="number"
            inputMode="numeric"
            min={1}
            max={MEASURE_CEILING[measure]}
            step={1}
            required
            defaultValue={line?.suggestedReps ?? undefined}
            className={field}
          />
        </label>
        <label className="col-span-1 flex flex-col gap-1 text-sm">
          <span>{t("weight")}</span>
          <input
            name="weightValue" aria-describedby={statusId} aria-invalid={state.error || belowBar ? true : undefined} autoComplete="off"
            type="number"
            inputMode="decimal"
            min={0}
            max={2000}
            step="any"
            required={!line?.weightOptional}
            value={weight}
            onChange={(event) => setWeight(event.target.value)}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span>{t("unit")}</span>
          <select name="weightUnit" value={weightUnit} onChange={(event) => setWeightUnit(event.target.value as WeightUnit)} className={field}>
            <option value="kg">kg</option>
            <option value="lb">lb</option>
          </select>
        </label>
      </div>

      <label className="flex flex-col gap-1 text-sm">
        <span>{t("rpe")}</span>
        <input name="rpe" aria-describedby={statusId} aria-invalid={state.error || belowBar ? true : undefined} autoComplete="off" type="number" inputMode="decimal" min={1} max={10} step={0.5} className={field} />
      </label>

      <div id={statusId} aria-live="polite" className="min-h-5 text-sm">
        {plates !== null ? (
          <p className="text-neutral-600">{t("platesPerSide", { weight: formatWeight(fromKg(plates, weightUnit), weightUnit) })}</p>
        ) : null}
        {belowBar ? <p className="text-red-800">{t("errors.weight_below_bar")}</p> : null}
        {state.error ? <p className="text-red-800">{t(`errors.${state.error}`)}</p> : null}
        {state.saved && !state.error ? <p className="text-green-800">{t("saved")}</p> : null}
      </div>

      <button type="submit" disabled={pending || !guard.ready} className="min-h-11 rounded bg-neutral-900 px-4 py-2 text-white disabled:opacity-60">
        {t("addSet")}
      </button>
    </form>
  );
}
