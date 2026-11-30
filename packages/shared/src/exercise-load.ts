import type { ExerciseEquipmentId } from "./exercise-library";
import type { LoadRule } from "./program";

// Whether an exercise is loaded with something other than the body (issue 315). A line with no weight given is stored with the load type
// `bodyweight`, so the screens use this to tell "no weight given" from "bodyweight". It only decides what is worded, nothing is stored.

/** What `exercises` says about how an exercise is loaded. Every field may be missing: then it says nothing */
export type ExerciseLoadSource = {
  equipment?: string | null | undefined;
  default_bar_id?: string | null | undefined;
  default_load_rule?: string | null | undefined;
};

/** Equipment whose weight is the load of the exercise. A band, a box or a pull-up bar is not on this list and reads as stored */
const weightedEquipment: ReadonlySet<string> = new Set<ExerciseEquipmentId>([
  "barbell", "dumbbell", "machine", "cable", "trap_bar", "sled", "kettlebell", "ez_bar", "landmine", "sandbag", "medicine_ball",
]);

/** Load rules that only make sense with a weight in the hands or on a sled. `total` is the value of every line and says nothing */
const weightedRules: ReadonlySet<string> = new Set<LoadRule>(["per_dumbbell", "combined", "sled"]);

/**
 * True when the line or its exercise shows that the load is external. The rule of the line goes first, then the exercise: "added to body
 * weight" and the equipment `bodyweight` mean the body, then weighted equipment, a usual bar or a weighted default rule mean external.
 * Without any of these (an exercise that was not read, or an own one with no data) the answer is false and the line reads as stored.
 */
export function usesExternalLoad(exercise: ExerciseLoadSource | undefined, loadRule?: string | null): boolean {
  if (loadRule === "added_to_bodyweight") return false;
  if (loadRule && weightedRules.has(loadRule)) return true;
  if (!exercise || exercise.default_load_rule === "added_to_bodyweight" || exercise.equipment === "bodyweight") return false;
  return weightedEquipment.has(exercise.equipment ?? "") || Boolean(exercise.default_bar_id) || weightedRules.has(exercise.default_load_rule ?? "");
}

/** Equipment of work with no load to speak of: neither a weight nor the body is what a person logs on it (issue 338) */
const unloadedEquipment: ReadonlySet<string> = new Set<ExerciseEquipmentId>(["bike", "jump_rope", "battle_rope"]);

/**
 * True when the screens must say neither a weight nor "bodyweight": a bike or a rope. A rule of the line or of the exercise that names a
 * weight or the body goes first, and so does a usual bar. `unknown` is how the history reads a set with no stored rule, and names
 * neither (issue 344). It only decides what is worded, nothing is stored.
 */
export function takesNoLoad(exercise: ExerciseLoadSource | undefined, loadRule?: string | null): boolean {
  if (!exercise || !unloadedEquipment.has(exercise.equipment ?? "") || exercise.default_bar_id) return false;
  return [loadRule, exercise.default_load_rule].every((rule) => !rule || rule === "total" || rule === "unknown");
}
