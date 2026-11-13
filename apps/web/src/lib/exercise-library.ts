import { EXERCISE_LIBRARY, exerciseMatches, paginate, type ExerciseListQuery } from "@gym/shared";
import { z } from "zod";

// Shapes and pure rules of the exercise library screen (issue 143). The pages read with the session of the person and row level
// security (exercises_select: public ones and the own ones), these functions only shape what came back.

/** What the list reads of an exercise: one row with its translations, nothing else */
export const LIST_COLUMNS = "id, slug, category, equipment, primary_muscles, is_public, created_by, exercise_translations(locale, name)";

export const listRowSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  category: z.string(),
  equipment: z.string().nullable(),
  primary_muscles: z.array(z.string()),
  is_public: z.boolean(),
  created_by: z.uuid().nullable(),
  exercise_translations: z.array(z.object({ locale: z.string(), name: z.string() })),
});
export type ListRow = z.infer<typeof listRowSchema>;

/** The detail reads the descriptions too, and the default bar with its weight */
export const DETAIL_COLUMNS = "id, slug, category, equipment, primary_muscles, is_public, created_by, default_bar_id, exercise_translations(locale, name, description), bars(name, weight_kg)";

export const detailRowSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  category: z.string(),
  equipment: z.string().nullable(),
  primary_muscles: z.array(z.string()),
  is_public: z.boolean(),
  created_by: z.uuid().nullable(),
  default_bar_id: z.uuid().nullable(),
  exercise_translations: z.array(z.object({ locale: z.string(), name: z.string(), description: z.string().nullable() })),
  bars: z.object({ name: z.string(), weight_kg: z.coerce.number() }).nullable(),
});
export type DetailRow = z.infer<typeof detailRowSchema>;

type Translated = { slug: string; exercise_translations: { locale: string; name: string }[] };

/** The name in the language of the person, then the other language, then the slug: never an empty title */
export function localizedName(row: Translated, locale: string): string {
  const own = row.exercise_translations.find((entry) => entry.locale === locale)?.name;
  if (own) return own;
  const other = row.exercise_translations.find((entry) => entry.name.trim() !== "")?.name;
  return other ?? row.slug;
}

/** True for an exercise the person owns: private and created by them. Public ones are read only for everyone here */
export function isOwn(row: { is_public: boolean; created_by: string | null }, userId: string): boolean {
  return !row.is_public && row.created_by === userId;
}

export type ExerciseListItem = { id: string; name: string; own: boolean; category: string; equipment: string | null; muscles: string[] };

export type ExerciseListModel = {
  items: ExerciseListItem[];
  page: number;
  pages: number;
  total: number;
  /** The read reached its limit, so the list may not hold everything and says so */
  truncated: boolean;
};

/**
 * Filters, sorts and cuts the rows of the list. The database already narrowed by origin, category and equipment, they are
 * checked again here so a row that is not visible to this person never shows even if a query changes. The search runs in code,
 * over the names in both languages and the slug, never inside a query.
 */
export function buildExerciseList(rows: readonly ListRow[], userId: string, locale: string, query: ExerciseListQuery): ExerciseListModel {
  const visible = rows.filter((row) => (row.is_public || isOwn(row, userId)) && (query.origin === "all" || (query.origin === "public" ? row.is_public : isOwn(row, userId))) && (query.category === null || row.category === query.category) && (query.equipment === null || row.equipment === query.equipment) && (query.muscle === null || row.primary_muscles.includes(query.muscle)));
  const matching = visible.filter((row) => exerciseMatches(query.q, row.exercise_translations.map((entry) => entry.name), row.slug));
  const items = matching
    .map((row): ExerciseListItem => ({ id: row.id, name: localizedName(row, locale), own: isOwn(row, userId), category: row.category, equipment: row.equipment, muscles: row.primary_muscles }))
    .sort((a, b) => a.name.localeCompare(b.name, locale, { sensitivity: "base" }) || a.id.localeCompare(b.id));
  const paged = paginate(items, query.page);
  return { items: paged.items, page: paged.page, pages: paged.pages, total: paged.total, truncated: rows.length >= EXERCISE_LIBRARY.readLimit };
}

/** The address of the list with some parameters changed. Only what is set is written, the page goes back to the first one */
export function listHref(query: ExerciseListQuery, change: Partial<ExerciseListQuery> = {}): string {
  const next = { ...query, page: 1, ...change };
  const params = new URLSearchParams();
  if (next.q) params.set("q", next.q);
  if (next.origin !== "all") params.set("origin", next.origin);
  if (next.category) params.set("category", next.category);
  if (next.equipment) params.set("equipment", next.equipment);
  if (next.muscle) params.set("muscle", next.muscle);
  if (next.page > 1) params.set("page", String(next.page));
  const text = params.toString();
  return text ? `/app/programs/exercises?${text}` : "/app/programs/exercises";
}

/** What an own exercise is used by, counted from the rows of the person. Any of them blocks the delete */
export type ExerciseUsage = { lines: number; sets: number; maxes: number; prescriptions: number };

export const usageBlocksDelete = (usage: ExerciseUsage): boolean => usage.lines > 0 || usage.sets > 0 || usage.maxes > 0 || usage.prescriptions > 0;
