"use client";

import { MEASURE_CEILING, prescriptionMeasures, resolveBarLoad, suggestionForMode, type PrescriptionMeasure, type WeightMode, type WeightUnit } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { addSetAction, type SetState } from "@/app/actions/workouts";
import { BarSelector, BarSummary } from "@/components/bar-selector";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, inputClass, selectClass } from "@/components/ui/field";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { measureAfterExerciseChange } from "@/lib/free-measure";

export type ExerciseOption = {
  id: string;
  name: string;
  category: string;
  defaultBarId: string | null;
  /** What a free set of this exercise counts to start with. Only a starting point, the person can change it */
  defaultMeasure?: PrescriptionMeasure | null;
};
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
  /**
   * The form sits inside a line or a group of the open workout, next to other forms. Its save button is outlined, so the page keeps
   * one filled button: the free exercise form, or the form of the current line, which are left as `false`
   */
  nested?: boolean;
};

export function SetForm({ workoutLogId, exercises, bars, unit, line, nested = false }: Props) {
  const t = useTranslations("Log");
  const barText = useTranslations("BarSelector");
  const [state, formAction, pending] = useActionState<SetState, FormData>(addSetAction, {});
  const guard = useGuardedSubmit(formAction);
  const statusId = useId();
  const summaryId = useId();
  const modeHelpId = useId();
  const [exerciseId, setExerciseId] = useState(line?.exerciseId ?? exercises[0]?.id ?? "");
  const [barId, setBarId] = useState(line ? line.barId : (exercises[0]?.defaultBarId ?? ""));
  const [mode, setMode] = useState<WeightMode>("total");
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(unit);
  const [weight, setWeight] = useState(line?.suggestedWeight != null ? String(line.suggestedWeight) : "");
  // The suggested weight of a prescribed line is a total. While the person has not typed in the field it follows the mode and the
  // bar (plates only starts as the suggestion minus the bar), once they type, their number is theirs and is never changed
  const [edited, setEdited] = useState(false);
  // A set linked to a line counts what the line prescribes. A free set starts from the default of its exercise, then reps, and the person can change it
  const [freeMeasure, setFreeMeasure] = useState<PrescriptionMeasure>(exercises[0]?.defaultMeasure ?? "reps");
  const [measureTouched, setMeasureTouched] = useState(false);
  const measure: PrescriptionMeasure = line?.measure ?? freeMeasure;

  const bar = bars.find((candidate) => candidate.id === barId) ?? null;
  const typed = Number(weight);
  const resolved = weight.trim() !== "" && Number.isFinite(typed) && typed > 0 ? resolveBarLoad({ typed, unit: weightUnit, mode, barKg: bar ? bar.weightKg : null }) : null;
  const refused = resolved !== null && !resolved.ok;

  const categories = [...new Set(exercises.map((exercise) => exercise.category))];
  const invalid = Boolean(state.error) || refused;

  /** The field after a change of mode or bar, when the number still comes from the suggestion of the line */
  function followSuggestion(nextMode: WeightMode, nextBarId: string) {
    if (edited || line?.suggestedWeight == null || weightUnit !== unit) return;
    const nextBar = bars.find((candidate) => candidate.id === nextBarId) ?? null;
    setWeight(String(suggestionForMode({ suggested: line.suggestedWeight, unit, mode: nextMode, barKg: nextBar ? nextBar.weightKg : null })));
  }

  function chooseMode(next: WeightMode) {
    setMode(next);
    followSuggestion(next, barId);
  }

  function chooseBar(next: string) {
    setBarId(next);
    followSuggestion(mode, next);
  }

  function chooseExercise(id: string) {
    setExerciseId(id);
    // A measure the person picked by hand stays, one that only came from a default follows the new exercise
    setFreeMeasure((current) => measureAfterExerciseChange({ current, touched: measureTouched, next: exercises.find((exercise) => exercise.id === id)?.defaultMeasure }));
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
        <Field label={t("exercise")}>
          {(control) => (
            <select {...control} name="exerciseId" value={exerciseId} onChange={(event) => chooseExercise(event.target.value)} className={selectClass}>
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
      )}

      {line ? null : (
        <Field label={t("measureChoice")}>
          {(control) => (
            <select {...control} name="measure" value={freeMeasure} onChange={(event) => { setMeasureTouched(true); setFreeMeasure(prescriptionMeasures.find((value) => value === event.target.value) ?? "reps"); }} className={selectClass}>
              {prescriptionMeasures.map((value) => (
                <option key={value} value={value}>
                  {t(`measures.${value}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}

      <BarSelector bars={bars} unit={weightUnit} mode={mode} onModeChange={chooseMode} barId={barId} onBarChange={chooseBar} helpId={modeHelpId} />

      <div className="grid grid-cols-1 gap-5 min-[420px]:grid-cols-3">
        <Field label={t(`measures.${measure}`)} describedBy={statusId}>
          {(control) => (
            <input
              {...control}
              name="reps"
              aria-invalid={invalid ? true : undefined}
              autoComplete="off"
              type="number"
              inputMode="numeric"
              min={1}
              max={MEASURE_CEILING[measure]}
              step={1}
              required
              defaultValue={line?.suggestedReps ?? undefined}
              className={inputClass}
            />
          )}
        </Field>
        <Field label={mode === "plates" ? barText("weightPlates") : t("weight")} describedBy={`${summaryId} ${statusId}`}>
          {(control) => (
            <input
              {...control}
              name="weightValue"
              aria-invalid={invalid ? true : undefined}
              autoComplete="off"
              type="number"
              inputMode="decimal"
              min={0}
              max={2000}
              step="any"
              required={!line?.weightOptional}
              value={weight}
              onChange={(event) => {
                setEdited(true);
                setWeight(event.target.value);
              }}
              className={inputClass}
            />
          )}
        </Field>
        <Field label={t("unit")}>
          {(control) => (
            <select {...control} name="weightUnit" value={weightUnit} onChange={(event) => setWeightUnit(event.target.value as WeightUnit)} className={selectClass}>
              <option value="kg">kg</option>
              <option value="lb">lb</option>
            </select>
          )}
        </Field>
      </div>

      <Field label={t("rpe")} describedBy={statusId}>
        {(control) => (
          <input {...control} name="rpe" aria-invalid={invalid ? true : undefined} autoComplete="off" type="number" inputMode="decimal" min={1} max={10} step={0.5} className={inputClass} />
        )}
      </Field>

      <BarSummary id={summaryId} typed={weight} unit={weightUnit} mode={mode} bars={bars} barId={barId} emptyAllowed={line?.weightOptional ?? false} perSide />

      <div id={statusId} aria-live="polite" className="text-base empty:-mt-4">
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

      <Button type="submit" size="lg" variant={nested ? "secondary" : "primary"} disabled={pending || !guard.ready} className="w-full disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:self-start">
        {t("addSet")}
      </Button>
    </form>
  );
}
