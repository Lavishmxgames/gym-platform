/** What the confirmation to finish a workout tells: only counts of what the person performed */
export type FinishSummary = {
  /** Sets logged in the workout, of any exercise */
  sets: number;
  /** Different exercises with at least one set */
  exercises: number;
  /** Exercise lines of the planned session and how many have no set. Null for a free workout */
  planned: { lines: number; pending: number } | null;
};

/**
 * Counts for the confirmation, from the own sets of one workout. `lineIds` are the exercise lines of the planned session
 * (free text notes left out), null for a free workout. A line has sets only when a set is linked to it, as on the screens.
 */
export function finishSummary(sets: readonly { exercise_id: string; workout_exercise_id?: string | null }[], lineIds: readonly string[] | null): FinishSummary {
  const linked = new Set(sets.map((set) => set.workout_exercise_id));
  return {
    sets: sets.length,
    exercises: new Set(sets.map((set) => set.exercise_id)).size,
    planned: lineIds === null ? null : { lines: lineIds.length, pending: lineIds.filter((id) => !linked.has(id)).length },
  };
}
