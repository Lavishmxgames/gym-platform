import type { ExerciseLoadRule, ExerciseMeasure } from "./exercises-2026-11";
import { newExercises } from "./exercises-2026-11";

// Default measure and load rule of every PUBLIC catalog exercise (issue 143, ADR 0028). Migration 0037 writes these into
// `exercises.default_measure` and `exercises.default_load_rule`. They are only the starting point of a prescription line or
// a free set: whatever a person types, or a prescription says, always wins (prescribed and performed data stay apart).
//
// The 151 exercises of exercises-2026-11.ts already carry their defaults. The 44 exercises of migration 0005 are listed here,
// keyed by slug. A module that was already migrated is not edited, so this is the one place for both groups.

export type ExerciseDefaults = { measure: ExerciseMeasure; loadRule: ExerciseLoadRule };

const reps = (loadRule: ExerciseLoadRule = "total"): ExerciseDefaults => ({ measure: "reps", loadRule });
const seconds = (loadRule: ExerciseLoadRule = "total"): ExerciseDefaults => ({ measure: "seconds", loadRule });
const meters = (loadRule: ExerciseLoadRule = "total"): ExerciseDefaults => ({ measure: "meters", loadRule });

/** The 44 public exercises of the seed of migration 0005 */
export const seedExerciseDefaults: Readonly<Record<string, ExerciseDefaults>> = {
  "back-squat": reps(),
  "front-squat": reps(),
  "bulgarian-split-squat": reps("per_dumbbell"),
  "leg-press": reps(),
  "romanian-deadlift": reps(),
  "deadlift": reps(),
  "trap-bar-deadlift": reps(),
  "hip-thrust": reps(),
  "walking-lunge": reps("per_dumbbell"),
  "leg-curl": reps(),
  "leg-extension": reps(),
  "standing-calf-raise": reps(),
  "bench-press": reps(),
  "incline-bench-press": reps(),
  "overhead-press": reps(),
  "dumbbell-shoulder-press": reps("per_dumbbell"),
  "barbell-row": reps(),
  "pull-up": reps("added_to_bodyweight"),
  "chin-up": reps("added_to_bodyweight"),
  "lat-pulldown": reps(),
  "seated-cable-row": reps(),
  "face-pull": reps(),
  "dumbbell-curl": reps("per_dumbbell"),
  "triceps-pushdown": reps(),
  "farmer-walk": meters("combined"),
  "suitcase-carry": meters(),
  "box-jump": reps(),
  "pogo-jump": reps(),
  "sled-push": meters("sled"),
  "sprint-30m": meters(),
  "pallof-press": reps(),
  "side-plank": seconds(),
  "plank": seconds(),
  "dead-bug": reps(),
  "medicine-ball-rotational-throw": reps(),
  "isometric-neck-hold": seconds(),
  "neck-flexion-extension": reps(),
  "hip-flexor-stretch": seconds(),
  "thoracic-rotation": reps(),
  "ankle-mobility": reps(),
  "band-pull-apart": reps(),
  "rowing-machine": meters(),
  "easy-run-zone-2": seconds(),
  "walk": seconds(),
};

/** Slug to defaults for the 195 public exercises: the seed ones first, then the ones of the November 2026 module */
export function catalogDefaults(): ReadonlyMap<string, ExerciseDefaults> {
  const all = new Map<string, ExerciseDefaults>(Object.entries(seedExerciseDefaults));
  for (const exercise of newExercises) all.set(exercise.slug, { measure: exercise.measure, loadRule: exercise.loadRule });
  return all;
}
