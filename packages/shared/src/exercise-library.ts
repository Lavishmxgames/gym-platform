import { z } from "zod";
import { exerciseCategories, loadRules, prescriptionMeasures, type ExerciseCategory } from "./program";
import { hasUnsafeCharacters, normalizeName, stripUnsafeCharacters } from "./program-import";

// The exercise library screen (issue 143): what the list may ask for, how a search matches, and what an own exercise may hold.
// The limits are the ones the database enforces (exercises and exercise_translations CHECKs, migrations 0001 and 0008).

/** Identifiers of `exercises.equipment`. The interface translates them. The same list as the public catalog, a test in packages/db keeps both equal */
export const exerciseEquipmentIds = [
  "barbell", "dumbbell", "machine", "cable", "bodyweight", "trap_bar", "box", "sled", "band", "medicine_ball",
  "kettlebell", "ez_bar", "bench", "landmine", "pull_up_bar", "dip_bars", "ab_wheel", "hyperextension_bench", "foam_roller", "bike",
  "jump_rope", "battle_rope", "cones", "agility_ladder", "hurdle", "wall", "sandbag", "pool", "hill",
] as const;
export type ExerciseEquipmentId = (typeof exerciseEquipmentIds)[number];

/** Identifiers of `exercises.primary_muscles`, same rule as the equipment */
export const exerciseMuscleIds = [
  "abductors", "adductors", "back", "biceps", "calves", "cardio", "chest", "core", "forearms", "full_body", "glutes", "hamstrings", "hip_flexors",
  "lateral_deltoids", "lats", "lower_back", "neck", "obliques", "quadriceps", "rear_deltoids", "rotator_cuff", "shoulders", "traps", "triceps", "upper_back",
] as const;
export type ExerciseMuscleId = (typeof exerciseMuscleIds)[number];

export const EXERCISE_LIBRARY = {
  /** Exercises on a page of the list */
  pageSize: 20,
  /** Highest page number the list accepts */
  maxPage: 500,
  /** Longest search text, in characters */
  queryMax: 80,
  /** Most exercises the list reads to search in code. A read that reaches it may miss rows, so the list says so and never pretends to be complete */
  readLimit: 1000,
  /** Matches the column limits: exercise_translations_name_len and description_len, exercises_equipment_len */
  nameMax: 120,
  descriptionMax: 2000,
} as const;

export const exerciseOrigins = ["all", "public", "own"] as const;
export type ExerciseOrigin = (typeof exerciseOrigins)[number];

export type ExerciseListQuery = {
  /** The search text, trimmed and cut to the limit. Empty means no search */
  q: string;
  origin: ExerciseOrigin;
  category: ExerciseCategory | null;
  equipment: ExerciseEquipmentId | null;
  /** One primary muscle. The data of the library has it, so it narrows the list in code like the search */
  muscle: ExerciseMuscleId | null;
  page: number;
};

type RawParam = string | string[] | undefined;

const first = (value: RawParam): string | undefined => (Array.isArray(value) ? value[0] : value);

/**
 * Reads the query string of the list. Every value is checked against a whitelist or a range and a bad one falls back to
 * its default, so a hostile or stale link still opens the list. The search text is never used to build a query: it is
 * only compared in code (see `exerciseMatches`).
 */
export function parseExerciseListQuery(raw: Record<string, RawParam>): ExerciseListQuery {
  // Control characters, line breaks, format characters (zero width, bidirectional overrides) and lone surrogates have no place in a
  // search. The text is cut after the first clean up and cleaned again, so the cut never leaves half of a surrogate pair
  const q = stripUnsafeCharacters(
    stripUnsafeCharacters((first(raw.q) ?? "").replace(/\p{Cc}+/gu, " "))
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, EXERCISE_LIBRARY.queryMax),
  ).trim();
  const origin = z.enum(exerciseOrigins).safeParse(first(raw.origin));
  const category = z.enum(exerciseCategories).safeParse(first(raw.category));
  const equipment = z.enum(exerciseEquipmentIds).safeParse(first(raw.equipment));
  const muscle = z.enum(exerciseMuscleIds).safeParse(first(raw.muscle));
  const page = z.string().regex(/^[0-9]{1,3}$/).safeParse(first(raw.page));
  const pageNumber = page.success ? Number(page.data) : 1;
  return {
    q,
    origin: origin.success ? origin.data : "all",
    category: category.success ? category.data : null,
    equipment: equipment.success ? equipment.data : null,
    muscle: muscle.success ? muscle.data : null,
    page: Math.min(Math.max(pageNumber, 1), EXERCISE_LIBRARY.maxPage),
  };
}

/**
 * True when every word of the search is in the names, the slug or the equipment text. Case, accents and punctuation do not
 * count ("sentadilla bulgara" finds "Sentadilla búlgara"). `names` are the names in every language.
 */
export function exerciseMatches(q: string, names: readonly string[], slug: string): boolean {
  const words = normalizeName(q).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [...names, slug].map(normalizeName).join(" ");
  return words.every((word) => haystack.includes(word));
}

export type Paged<T> = { items: T[]; page: number; pages: number; total: number };

/** One page of a list. A page past the end shows the last one, an empty list is one empty page */
export function paginate<T>(all: readonly T[], page: number, size: number = EXERCISE_LIBRARY.pageSize): Paged<T> {
  const pages = Math.max(1, Math.ceil(all.length / size));
  const current = Math.min(Math.max(page, 1), pages);
  return { items: all.slice((current - 1) * size, current * size), page: current, pages, total: all.length };
}

// Names and descriptions are text that is stored and shown back: NUL, control and format characters (zero width, bidirectional overrides)
// and lone surrogates are refused, with the same rule as the routine importer. A name is one line, a description may keep its line breaks.
const text = (max: number) => z.string().trim().max(max).refine((value) => !hasUnsafeCharacters(value), "unsafe_text");
const optionalText = (max: number) => text(max).transform((value) => (value === "" ? null : value));
const readableName = text(EXERCISE_LIBRARY.nameMax)
  .refine((value) => !/[\r\n]/.test(value), "name_one_line")
  .refine((value) => value === "" || normalizeName(value) !== "", "name_unreadable");

/**
 * What the form of an own exercise sends. The names are in Spanish and in English, at least one is needed and the other one
 * copies it, as the importer does. Equipment, the default measure and the default load rule are one value of their list or empty. Nothing about the owner, the slug or the origin is read.
 */
export const ownExerciseInputSchema = z
  .object({
    nameEs: readableName,
    nameEn: readableName,
    descriptionEs: optionalText(EXERCISE_LIBRARY.descriptionMax),
    descriptionEn: optionalText(EXERCISE_LIBRARY.descriptionMax),
    category: z.enum(exerciseCategories),
    equipment: z.union([z.enum(exerciseEquipmentIds), z.literal("")]).transform((value) => (value === "" ? null : value)),
    // The starting measure and load rule of the exercise (migration 0037, ADR 0028). Empty or missing means no default
    defaultMeasure: z
      .union([z.enum(prescriptionMeasures), z.literal("")])
      .default("")
      .transform((value) => (value === "" ? null : value)),
    defaultLoadRule: z
      .union([z.enum(loadRules), z.literal("")])
      .default("")
      .transform((value) => (value === "" ? null : value)),
  })
  .refine((value) => value.nameEs !== "" || value.nameEn !== "", { path: ["nameEs"], message: "name_required" })
  .transform((value) => ({ ...value, nameEs: value.nameEs || value.nameEn, nameEn: value.nameEn || value.nameEs }));
export type OwnExerciseInput = z.infer<typeof ownExerciseInputSchema>;

/**
 * What the form that merges an own exercise into a public one sends (issue 163, ADR 0023): the two ids and the confirmation. Both
 * ids are checked again by the database function, which only moves rows of the signed in person and only into a public exercise.
 */
export const mergeExerciseInputSchema = z
  .object({ exerciseId: z.uuid(), targetId: z.uuid(), confirm: z.literal("yes") })
  .refine((value) => value.exerciseId !== value.targetId, { path: ["targetId"], message: "same_exercise" });
export type MergeExerciseInput = z.infer<typeof mergeExerciseInputSchema>;
