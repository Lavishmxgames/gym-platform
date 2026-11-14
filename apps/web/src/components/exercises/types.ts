import type { ExerciseListModel } from "@/lib/exercise-library";

/** A block that can fail on its own, as in the Routines screens */
export type Loaded<T> = { ok: true; value: T } | { ok: false };

export type ExerciseList = Loaded<ExerciseListModel>;

export type ExerciseDetailModel = {
  id: string;
  /** The name in the language of the person */
  name: string;
  own: boolean;
  category: string;
  equipment: string | null;
  /** The starting measure and load rule of the exercise, null when it has none */
  defaultMeasure: string | null;
  defaultLoadRule: string | null;
  muscles: string[];
  nameEs: string | null;
  nameEn: string | null;
  /** The default bar. The weight is null when the unit of the person is not known: no kilograms are guessed */
  bar: { name: string; weight: string | null } | null;
};

export type ExerciseUsageModel = { lines: number; sets: number; maxes: number; prescriptions: number; routines: { id: string; name: string }[] | null };
