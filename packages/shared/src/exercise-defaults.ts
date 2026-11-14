import { loadRules, prescriptionMeasures, type LoadRule, type PrescriptionMeasure } from "./program";

// Default measure and load rule of an exercise (issue 143, ADR 0028). They are STARTING POINTS: one rule everywhere,
// `what the person typed ?? the default of the exercise ?? reps and total`. A default never replaces a typed value or a prescription,
// and nothing already stored is read through it (prescribed data and performed data stay apart).

/** What `exercises.default_measure` and `exercises.default_load_rule` hold. Null means the exercise has no opinion. */
export type ExerciseDefaultValues = { measure: PrescriptionMeasure | null; loadRule: LoadRule | null };

/** Defaults of the exercise each key of a routine file resolved to. A key whose exercise has no default is missing. */
export type DefaultsByKey = ReadonlyMap<string, ExerciseDefaultValues>;

/** Reads the two columns of a row of the database. A value outside the enums is dropped to null, never trusted. */
export function readExerciseDefaults(row: { default_measure?: unknown; default_load_rule?: unknown }): ExerciseDefaultValues {
  const measure = prescriptionMeasures.find((value) => value === row.default_measure) ?? null;
  const loadRule = loadRules.find((value) => value === row.default_load_rule) ?? null;
  return { measure, loadRule };
}

export type LineChoice = {
  /** What the person or the file said. Undefined is "not said", which is the only case a default may fill */
  measure?: PrescriptionMeasure | undefined;
  loadRule?: LoadRule | undefined;
  /** How the load of the line is prescribed. A default load rule must not invent a load */
  loadType: string;
  /** The line gives the weight of the bar, so its load is the total with the bar */
  hasBarKg?: boolean;
};

/**
 * The measure and the load rule a line starts with. A typed value always wins. A weight of the bar means the total with the bar. The
 * rule "added to body weight" is taken from a default only when the line really carries a weight added to the body (`fixed_kg`).
 */
export function resolveLineDefaults(choice: LineChoice, defaults: ExerciseDefaultValues | undefined): { measure: PrescriptionMeasure; loadRule: LoadRule } {
  const measure = choice.measure ?? defaults?.measure ?? "reps";
  if (choice.loadRule !== undefined) return { measure, loadRule: choice.loadRule };
  if (choice.hasBarKg) return { measure, loadRule: "total" };
  const wanted = defaults?.loadRule ?? null;
  const usable = wanted !== null && (wanted !== "added_to_bodyweight" || choice.loadType === "fixed_kg");
  return { measure, loadRule: usable ? wanted : "total" };
}
