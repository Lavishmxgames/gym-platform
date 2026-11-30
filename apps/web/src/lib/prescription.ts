import { formatWeight, prescribedLoadInUnit, snapshotLoadInUnit, takesNoLoad, usesExternalLoad, type ExerciseLoadSource, type PrescriptionSnapshot, type WeightUnit } from "@gym/shared";
import type { LineRow } from "@/lib/program-data";

/** Translator of the `Programs` namespace, kept loose so it works with the server and the test doubles. */
export type Translate = (key: string, values?: Record<string, string | number>) => string;

/** `5`, `5-8` or nothing, the number part of what a line prescribes. */
export function repsText(line: Pick<LineRow, "reps_min" | "reps_max">): string {
  if (line.reps_min === null) return "";
  return line.reps_min === line.reps_max || line.reps_max === null ? `${line.reps_min}` : `${line.reps_min}-${line.reps_max}`;
}

/** The target of the line with its measure: `5-8`, `30 s` or `20 m`, and "each side" when it is per side. */
export function targetText(line: Pick<LineRow, "reps_min" | "reps_max" | "measure" | "per_side">, t: Translate): string {
  const reps = repsText(line);
  if (!reps) return "";
  const value = t(`measureValue.${line.measure}`, { value: reps });
  return line.per_side ? `${value} ${t("perSide")}` : value;
}

type LoadLine = Pick<LineRow, "load_type" | "percent_1rm" | "fixed_kg" | "target_rpe" | "load_rule">;

/**
 * What the line prescribes as a load, in the unit of the person. Null when it has none to show.
 * `savedLoadKg` is the load saved when a workout was finished: when it is given (even null) a percent load is
 * shown from it and never recomputed with the 1RM of today. `exercise` is what the library says about the exercise of the line: a line
 * stored as bodyweight on an externally loaded exercise has no weight given, so it shows no load, only its load rule when that is not the
 * plain total (issue 315). A line stored as bodyweight on a bike or a rope shows no load at all (issue 338).
 */
export function loadText(line: LoadLine, exercise: ExerciseLoadSource | undefined, maxKg: number | null, unit: WeightUnit, t: Translate, savedLoadKg?: number | null): string | null {
  let text: string | null = null;
  if (line.load_type === "percent_1rm" && line.percent_1rm !== null) {
    // A percent the database would refuse, or no recorded max, shows only the percent
    const load = savedLoadKg === undefined ? prescribedLoadInUnit(line, maxKg, unit) : snapshotLoadInUnit({ prescribed_load_kg: savedLoadKg }, unit);
    text = load === null ? t("percentNoMax", { percent: line.percent_1rm }) : t("percentLoad", { percent: line.percent_1rm, weight: formatWeight(load, unit) });
  } else if (line.load_type === "fixed_kg" && line.fixed_kg !== null) {
    const load = prescribedLoadInUnit(line, null, unit);
    if (load !== null) text = formatWeight(load, unit);
  } else if (line.load_type === "rpe" && line.target_rpe !== null) {
    text = t("rpe", { rpe: line.target_rpe });
  } else if (line.load_type === "bodyweight") {
    if (takesNoLoad(exercise, line.load_rule)) return null;
    // No weight given on an external load: there is no load to qualify, so the rule stands alone, and the plain total says nothing
    if (usesExternalLoad(exercise, line.load_rule)) return line.load_rule === "total" ? null : t(`loadRules.${line.load_rule}`);
    text = t("bodyweight");
  }
  // How the load is read matters when it is not the plain total on the bar
  return text !== null && line.load_rule !== "total" ? `${text} (${t(`loadRules.${line.load_rule}`)})` : text;
}

/**
 * The load to print next to the other pieces of a line. "bodyweight" next to a text such as "10 min" says nothing, so a bodyweight line
 * with a text prints no load, only its load rule when that is not the plain total: the text does not say how a weight is read (issue 338).
 */
function shownLoad(line: LoadLine & { prescription_text?: string | null | undefined }, load: string | null, t: Translate): string | null {
  if (load === null || !line.prescription_text || line.load_type !== "bodyweight") return load;
  return line.load_rule === "total" ? null : t(`loadRules.${line.load_rule}`);
}

/** The pieces of a prescription: the amount (sets of target), the detail (text, load, unit) and the rest period. */
export type PrescriptionParts = { amount: string; sets: number | null; target: string; detail: string[]; rest: string };

/**
 * The prescription of a line in separate pieces, so a screen can show the amount as a big number and the load as support text.
 * `prescriptionText` joins them, so both words the load the same way.
 */
export function prescriptionParts(line: LineRow, exercise: ExerciseLoadSource | undefined, maxKg: number | null, unit: WeightUnit, t: Translate): PrescriptionParts {
  const detail: string[] = [];
  const target = targetText(line, t);
  // Sets and reps first, then the text as the person wrote it ("10 min", or "heavy single at the end" next to 3 x 5)
  const amount = line.sets !== null && target ? t("setsReps", { sets: line.sets, reps: target }) : "";
  if (line.prescription_text) detail.push(line.prescription_text);
  const load = shownLoad(line, loadText(line, exercise, maxKg, unit, t), t);
  if (load !== null) detail.push(load);
  if (line.unit_text) detail.push(line.unit_text);
  return { amount, sets: amount ? line.sets : null, target: amount ? target : "", detail, rest: line.rest_seconds !== null ? t("rest", { seconds: line.rest_seconds }) : "" };
}

/** The whole line as the program page shows it: sets of target, load and rest. */
export function prescriptionText(line: LineRow, exercise: ExerciseLoadSource | undefined, maxKg: number | null, unit: WeightUnit, t: Translate): string {
  const { amount, detail, rest } = prescriptionParts(line, exercise, maxKg, unit, t);
  return [amount, ...detail, rest].filter(Boolean).join(" · ");
}

/** The equipment of a line and, when the load is the total with the bar, the weight of the bar. Empty when the line has neither. */
export function equipmentText(line: { equipment?: string | null | undefined; bar_kg?: number | null | undefined }, unit: WeightUnit, t: Translate): string {
  const parts: string[] = [];
  if (line.equipment) parts.push(line.equipment);
  if (line.bar_kg != null) parts.push(t("barWeight", { weight: formatWeight(prescribedBarInUnit(line.bar_kg, unit), unit) }));
  return parts.join(" · ");
}

/** The weight of a bar in the unit of the person, with the same rounding as the prescribed load */
export function prescribedBarInUnit(barKg: number, unit: WeightUnit): number {
  return prescribedLoadInUnit({ load_type: "fixed_kg", percent_1rm: null, fixed_kg: barKg }, null, unit) ?? barKg;
}

/**
 * The weight to preload in the set form, in the unit of the person. It is a suggestion the person confirms or
 * changes, nothing is stored until they send the set. Only lines that prescribe a load give one.
 */
export function suggestedWeight(line: LineRow, maxKg: number | null, unit: WeightUnit): number | null {
  return prescribedLoadInUnit(line, maxKg, unit);
}

/**
 * The saved copy of a line in pieces, like `prescriptionParts` does for the live line: the amount (sets of target), the text, the load
 * (the saved one, never recomputed from today's 1RM) and the text of the unit. The rest period is not part of the copy, so `rest` is empty.
 */
export function snapshotParts(snapshot: PrescriptionSnapshot, exercise: ExerciseLoadSource | undefined, unit: WeightUnit, t: Translate): PrescriptionParts {
  const detail: string[] = [];
  const target = targetText(snapshot, t);
  const amount = snapshot.sets !== null && target ? t("setsReps", { sets: snapshot.sets, reps: target }) : "";
  if (snapshot.prescription_text) detail.push(snapshot.prescription_text);
  const load = shownLoad(snapshot, loadText(snapshot, exercise, null, unit, t, snapshot.prescribed_load_kg), t);
  if (load !== null) detail.push(load);
  if (snapshot.unit_text) detail.push(snapshot.unit_text);
  return { amount, sets: amount ? snapshot.sets : null, target: amount ? target : "", detail, rest: "" };
}

/**
 * The prescription of a finished workout as it was saved when it ended: sets of target, the text as the person wrote it,
 * load and how the amount is read. The load of a percent line is the saved one, the rest period is not part of the
 * comparison and is not saved. A copy saved before migration 0029 has no text, and shows what it always showed.
 */
export function snapshotText(snapshot: PrescriptionSnapshot, exercise: ExerciseLoadSource | undefined, unit: WeightUnit, t: Translate): string {
  const parts: string[] = [];
  const target = targetText(snapshot, t);
  if (snapshot.sets !== null && target) parts.push(t("setsReps", { sets: snapshot.sets, reps: target }));
  if (snapshot.prescription_text) parts.push(snapshot.prescription_text);
  // The same rule as the program page
  const load = shownLoad(snapshot, loadText(snapshot, exercise, null, unit, t, snapshot.prescribed_load_kg), t);
  if (load !== null) parts.push(load);
  if (snapshot.unit_text) parts.push(snapshot.unit_text);
  return parts.join(" · ");
}
