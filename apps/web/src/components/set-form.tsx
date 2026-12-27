"use client";

import { barInUnit, convertTypedWeight, formatWeight, LOGGED_CEILING, MAX_TYPED_WEIGHT, prescriptionMeasures, resolveBarLoad, suggestionForMode, type PrescriptionMeasure, type WeightMode, type WeightUnit } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState, type FormEvent } from "react";
import { addSetAction, type SetState } from "@/app/actions/workouts";
import { BarSelector, BarSummary } from "@/components/bar-selector";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, helpClass, inputClass, selectClass } from "@/components/ui/field";
import { summaryLinkClass } from "@/components/ui/text-link";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { distanceWeightOptional, measureAfterExerciseChange } from "@/lib/free-measure";

export type ExerciseOption = {
  id: string;
  name: string;
  category: string;
  defaultBarId: string | null;
  /** What a free set of this exercise counts to start with. Only a starting point, the person can change it */
  defaultMeasure?: PrescriptionMeasure | null;
  /** How it is loaded, to know whether a free distance may go without a weight */
  equipment?: string | null | undefined;
};
export type BarOption = { id: string; name: string; weightKg: number };

/**
 * A prescription line the set answers. The values here are only the starting point of the form: the person
 * confirms or changes them, and only what they send is stored, together with the link to the line.
 */
export type PlannedLineOption = {
  id: string;
  exerciseId: string;
  /** Name of the exercise, for the controls that have to say which one they belong to */
  name: string;
  measure: PrescriptionMeasure;
  /** Reps, seconds or meters to start from, in the measure of the line */
  suggestedReps: number | null;
  /** In the unit of the person */
  suggestedWeight: number | null;
  /** A bodyweight line, or one added to the body weight, can be saved without a weight (blank or zero) */
  weightOptional: boolean;
  /** Bar to start from, empty for no bar */
  barId: string;
  /**
   * The last weight the person logged for this exercise, measure, load rule and side, a total in the unit of the person. It is the starting
   * weight only when the line prescribes none and `prefill` is true (false on a bodyweight line), else a reference. Missing means
   * there is none, `unavailable` that it could not be read
   */
  lastWeight?: { status: "found"; weight: number; otherUnitWeight: number; barIncluded: boolean; day: string; prefill: boolean } | { status: "unavailable" } | undefined;
};

/** The starting total of a form, in each unit. `unit` is the one of the person when it was built */
type Start = { unit: WeightUnit; weights: Record<WeightUnit, number | null> };

/**
 * The prescribed weight, else the last logged one when the line may start from it. A prescription is converted to the other unit. The last
 * weight comes from the page in both units, each read from the stored load, so it is never rounded twice (issue 344)
 */
function startOf(line: PlannedLineOption | undefined, unit: WeightUnit): Start | null {
  const other: WeightUnit = unit === "kg" ? "lb" : "kg";
  const make = (here: number, there: number | null): Start => ({ unit, weights: unit === "kg" ? { kg: here, lb: there } : { kg: there, lb: here } });
  const prescribed = line?.suggestedWeight;
  if (prescribed != null) return make(prescribed, convertTypedWeight(prescribed, unit, other));
  const last = line?.lastWeight;
  if (last?.status !== "found" || !last.prefill) return null;
  return make(last.weight, last.otherUnitWeight <= MAX_TYPED_WEIGHT ? last.otherUnitWeight : null);
}

type Props = {
  workoutLogId: string;
  exercises: ExerciseOption[];
  bars: BarOption[];
  unit: WeightUnit;
  line?: PlannedLineOption;
  /**
   * The form sits next to other forms of the open workout and is not the next one to use. Its save button is outlined, so the page keeps
   * one filled button: the form of the next set, or the free exercise form when no planned set is left, which are left as `false`
   */
  nested?: boolean;
};

/**
 * The form of one set. The free form shows every field. The form of a planned line (issue 326) shows the amount, the weight and Save, and
 * keeps the bar, the mode, the unit and the effort in a closed `details`: its fields stay in the form and are sent with the set.
 */
export function SetForm({ workoutLogId, exercises, bars, unit, line, nested = false }: Props) {
  const t = useTranslations("Log");
  const barText = useTranslations("BarSelector");
  const [state, formAction, pending] = useActionState<SetState, FormData>(addSetAction, {});
  const guard = useGuardedSubmit(formAction);
  const statusId = useId();
  const summaryId = useId();
  const modeHelpId = useId();
  const lastId = useId();
  const [exerciseId, setExerciseId] = useState(line?.exerciseId ?? exercises[0]?.id ?? "");
  const [mode, setMode] = useState<WeightMode>("total");
  const last = line?.lastWeight;
  const startNow = startOf(line, unit);
  // Null while the person has not touched the weight, the bar, the mode or the unit: the field, the bar and the unit then follow what the
  // page sends now, so a set saved or removed on another line is reflected. Once touched, a refreshed page moves nothing, the unit included
  const [own, setOwn] = useState<{ weight: string; barId: string; unit: WeightUnit; start: Start | null; typed: boolean } | null>(null);
  const startWeight = startNow?.weights[unit];
  const shown = own ?? { weight: startWeight != null ? String(startWeight) : "", barId: line ? line.barId : (exercises[0]?.defaultBarId ?? ""), unit, start: startNow, typed: false };
  const { weight, barId, unit: weightUnit } = shown;
  // A set linked to a line counts what the line prescribes. A free set starts from the default of its exercise, then reps, and the person can change it
  const [freeMeasure, setFreeMeasure] = useState<PrescriptionMeasure>(exercises[0]?.defaultMeasure ?? "reps");
  const [measureTouched, setMeasureTouched] = useState(false);
  // Held here so the closed disclosure of a planned line can say that an effort is filled in
  const [rpe, setRpe] = useState("");
  // The time of a distance belongs to one set only: it is cleared once saved and when the exercise or the measure changes
  const [time, setTime] = useState({ minutes: "", seconds: "" });
  const [badTime, setBadTime] = useState(false);
  const clearTime = () => {
    setTime({ minutes: "", seconds: "" });
    setBadTime(false);
  };
  const [open, setOpen] = useState(false);
  // Each answer of the action is a new object. A saved set takes its effort with it, so the next set never repeats it unseen. An error
  // about a field that is folded away opens the disclosure
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state.saved && !state.error) {
      setRpe("");
      clearTime();
    }
    const effort = Number(rpe);
    const badEffort = rpe.trim() !== "" && !(effort >= 1 && effort <= 10 && Number.isInteger(effort * 2));
    if (state.error === "plates_required" || state.error === "weight_below_bar" || (state.error === "invalid_input" && badEffort)) setOpen(true);
  }
  const measure: PrescriptionMeasure = line?.measure ?? freeMeasure;
  const weightOptional = line ? line.weightOptional : distanceWeightOptional(exercises.find((exercise) => exercise.id === exerciseId), measure);

  const bar = bars.find((candidate) => candidate.id === barId) ?? null;
  const typed = Number(weight);
  const resolved = weight.trim() !== "" && Number.isFinite(typed) && typed > 0 ? resolveBarLoad({ typed, unit: weightUnit, mode, barKg: bar ? bar.weightKg : null }) : null;
  const refused = resolved !== null && !resolved.ok;

  const categories = [...new Set(exercises.map((exercise) => exercise.category))];
  const invalid = Boolean(state.error) || refused;

  // Text the browser cannot read reaches the form as empty, and the set would be saved without its time and without a word
  function submit(event: FormEvent<HTMLFormElement>) {
    const unreadable = [...event.currentTarget.querySelectorAll<HTMLInputElement>("input[data-time]")].some((input) => input.validity.badInput);
    const whole = (value: string, max: number) => value === "" || (Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= max);
    const wrong = measure === "meters" && (unreadable || !whole(time.minutes, 1440) || !whole(time.seconds, 59));
    setBadTime(wrong);
    if (wrong) event.preventDefault();
    else guard.onSubmit(event);
  }

  /**
   * A change of mode, bar or unit. The starting weight is a total, so while the person has not typed a number the
   * field follows it: converted to the unit of the form, and without the bar in plates only. A typed number is theirs and is never changed
   */
  function follow(nextMode: WeightMode, nextBarId: string, nextUnit: WeightUnit) {
    const nextBar = bars.find((candidate) => candidate.id === nextBarId) ?? null;
    let nextWeight = shown.weight;
    const { start } = shown;
    if (!shown.typed && start) {
      let total = start.weights[nextUnit];
      const base = start.weights[start.unit];
      // A bar is worded with a nominal weight in pounds (ADR 0026), so a total that covered it could fall just under it once converted
      if (total !== null && base !== null && nextUnit !== start.unit && nextBar && base >= barInUnit(nextBar.weightKg, start.unit)) {
        // Raised only when it does fall under, so a total that already covers the bar keeps its decimals (issue 344)
        const floor = barInUnit(nextBar.weightKg, nextUnit);
        if (total < floor) total = Math.ceil(floor * 10) / 10;
      }
      // A starting weight that cannot be written in the other unit leaves the field empty, never a number of the wrong unit
      nextWeight = total === null ? "" : String(suggestionForMode({ suggested: total, unit: nextUnit, mode: nextMode, barKg: nextBar ? nextBar.weightKg : null }));
    }
    setOwn({ ...shown, barId: nextBarId, unit: nextUnit, weight: nextWeight });
  }

  function chooseMode(next: WeightMode) {
    setMode(next);
    follow(next, barId, weightUnit);
  }

  function chooseBar(next: string) {
    follow(mode, next, weightUnit);
  }

  function chooseUnit(next: WeightUnit) {
    follow(mode, barId, next);
  }

  // A weight typed for another set never follows into a distance that can go without one, where it would be stored unnoticed
  function weightFor(exercise: ExerciseOption | undefined, next: PrescriptionMeasure) {
    return distanceWeightOptional(exercise, next) ? { weight: "", typed: false } : {};
  }

  function chooseExercise(id: string) {
    setExerciseId(id);
    clearTime();
    const exercise = exercises.find((candidate) => candidate.id === id);
    // A measure the person picked by hand stays, one that only came from a default follows the new exercise
    const next = measureAfterExerciseChange({ current: freeMeasure, touched: measureTouched, next: exercise?.defaultMeasure });
    setFreeMeasure(next);
    // Each exercise brings its usual bar, the person can still change it
    setOwn({ ...shown, barId: exercise?.defaultBarId ?? "", ...weightFor(exercise, next) });
  }

  function chooseMeasure(next: PrescriptionMeasure) {
    setMeasureTouched(true);
    clearTime();
    setFreeMeasure(next);
    setOwn({ ...shown, ...weightFor(exercises.find((candidate) => candidate.id === exerciseId), next) });
  }

  const barSelector = <BarSelector bars={bars} unit={weightUnit} mode={mode} onModeChange={chooseMode} barId={barId} onBarChange={chooseBar} helpId={modeHelpId} />;

  const lastWeight = last ? (
    <div id={lastId} className="flex flex-col gap-1">
      {last.status === "unavailable" ? (
        <p className={helpClass}>{t("lastWeight.unavailable")}</p>
      ) : (
        <>
          <p className="text-base text-ink">{t(last.barIncluded ? "lastWeight.referenceWithBar" : "lastWeight.reference", { weight: formatWeight(last.weight, unit), date: last.day })}</p>
          {/* Only while it is true: the field still holds that weight */}
          {own === null && line?.suggestedWeight == null && last.prefill ? <p className={helpClass}>{t("lastWeight.prefilled")}</p> : null}
        </>
      )}
    </div>
  ) : null;

  // On a planned line a long word of a label breaks instead of leaving its narrow column
  const narrow = line ? "[overflow-wrap:anywhere]" : "";
  const weightName = mode === "plates" ? barText("weightPlates") : t("weight");

  const amountField = (
    <Field label={line ? t(`lineMeasures.${measure}`) : t(`measures.${measure}`)} describedBy={statusId} className={narrow}>
      {(control) => (
        <input
          {...control}
          name="reps"
          aria-invalid={invalid ? true : undefined}
          autoComplete="off"
          type="number"
          inputMode="numeric"
          min={1}
          max={LOGGED_CEILING[measure]}
          step={1}
          required
          defaultValue={line?.suggestedReps ?? undefined}
          className={inputClass}
        />
      )}
    </Field>
  );

  // The time of a distance. Both fields are optional: empty means only the distance is kept
  const timeFields =
    measure === "meters" ? (
      <fieldset className="grid grid-cols-2 gap-3 sm:max-w-xs">
        <legend className={`${helpClass} mb-1`}>{t("duration.legend")}</legend>
        {(["minutes", "seconds"] as const).map((part) => (
          <Field key={part} label={t(`duration.${part}`)} describedBy={statusId}>
            {(control) => (
              <input
                {...control}
                name={part === "minutes" ? "durationMinutes" : "durationSecs"}
                data-time
                value={time[part]}
                onChange={(event) => {
                  setTime({ ...time, [part]: event.target.value });
                  setBadTime(false);
                }}
                aria-invalid={invalid || badTime ? true : undefined}
                autoComplete="off"
                type="number"
                inputMode="numeric"
                min={0}
                max={part === "minutes" ? 1440 : 59}
                step={1}
                className={inputClass}
              />
            )}
          </Field>
        ))}
      </fieldset>
    ) : null;

  // On a planned line the unit select is folded away, so the label of the weight says the unit
  const weightField = (
    <Field label={line ? t(line.weightOptional ? "weightOptionalIn" : "weightIn", { label: weightName, unit: weightUnit }) : weightOptional ? t("weightOptionalIn", { label: weightName, unit: weightUnit }) : weightName} describedBy={[last ? lastId : "", summaryId, statusId].filter(Boolean).join(" ")} className={narrow}>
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
          required={!weightOptional}
          value={weight}
          onChange={(event) => setOwn({ ...shown, weight: event.target.value, typed: true })}
          className={inputClass}
        />
      )}
    </Field>
  );

  const unitField = (
    <Field label={t("unit")}>
      {(control) => (
        <select {...control} name="weightUnit" value={weightUnit} onChange={(event) => chooseUnit(event.target.value as WeightUnit)} className={selectClass}>
          <option value="kg">kg</option>
          <option value="lb">lb</option>
        </select>
      )}
    </Field>
  );

  const effortField = (
    <Field label={t("rpe")} describedBy={statusId}>
      {(control) => (
        <input
          {...control}
          name="rpe"
          aria-invalid={invalid ? true : undefined}
          autoComplete="off"
          type="number"
          inputMode="decimal"
          min={1}
          max={10}
          step={0.5}
          value={rpe}
          onChange={(event) => setRpe(event.target.value)}
          className={inputClass}
        />
      )}
    </Field>
  );

  const summary = <BarSummary id={summaryId} typed={weight} unit={weightUnit} mode={mode} bars={bars} barId={barId} emptyAllowed={weightOptional} perSide />;

  const status = (
    <div id={statusId} aria-live="polite" className="text-base empty:-mt-4">
      {badTime ? (
        <FormMessage tone="error" size="base">
          {t("errors.invalid_time")}
        </FormMessage>
      ) : state.error ? (
        <FormMessage tone="error" size="base">
          {t(`errors.${state.error}`)}
        </FormMessage>
      ) : null}
      {state.saved && !state.error && !badTime ? (
        <FormMessage tone="success" size="base">
          {t("saved")}
        </FormMessage>
      ) : null}
    </div>
  );

  // On a planned line the button sits beside the fields, as tall as them, and tells assistive technology its exercise
  const save = (
    <Button
      type="submit"
      size={line ? "md" : "lg"}
      variant={nested ? "secondary" : "primary"}
      disabled={pending || !guard.ready}
      aria-label={line ? t("saveSetOf", { name: line.name }) : undefined}
      className={`disabled:cursor-not-allowed disabled:opacity-60 ${line ? "col-span-2 min-h-13 px-4! min-[390px]:col-span-1" : "w-full sm:w-auto sm:self-start"}`}>
      {line ? t("save") : t("addSet")}
    </Button>
  );

  if (line) {
    return (
      <form method="post" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <input type="hidden" name="workoutLogId" value={workoutLogId} />
        <input type="hidden" name="exerciseId" value={line.exerciseId} />
        <input type="hidden" name="workoutExerciseId" value={line.id} />
        <input type="hidden" name="measure" value={line.measure} />
        {lastWeight}
        {/* Under 390 px the button takes its own row, so the two fields keep a usable width down to 320 px */}
        <div className="grid grid-cols-2 items-end gap-2 min-[390px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:max-w-lg sm:gap-3">
          {amountField}
          {weightField}
          {save}
        </div>
        {timeFields}
        {/* The total and the bar stay in view, so what will be stored is never a surprise (ADR 0026) */}
        {summary}
        {status}
        <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary className={summaryLinkClass}>
            <span>
              {t("moreOptions")}
              {rpe.trim() === "" ? null : ` · ${t("effortFilled", { value: rpe })}`}
              <span className="sr-only">: {line.name}</span>
            </span>
          </summary>
          <div className="flex flex-col gap-5 pt-3">
            {barSelector}
            {unitField}
            {effortField}
          </div>
        </details>
      </form>
    );
  }

  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="workoutLogId" value={workoutLogId} />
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
      <Field label={t("measureChoice")}>
        {(control) => (
          <select {...control} name="measure" value={freeMeasure} onChange={(event) => chooseMeasure(prescriptionMeasures.find((value) => value === event.target.value) ?? "reps")} className={selectClass}>
            {prescriptionMeasures.map((value) => (
              <option key={value} value={value}>
                {t(`measures.${value}`)}
              </option>
            ))}
          </select>
        )}
      </Field>
      {barSelector}
      <div className="grid grid-cols-1 gap-5 min-[420px]:grid-cols-3">
        {amountField}
        {weightField}
        {unitField}
      </div>
      {timeFields}
      {effortField}
      {summary}
      {status}
      {save}
    </form>
  );
}
