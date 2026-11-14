import { readExerciseDefaults, type CatalogExercise } from "@gym/shared";
import { z } from "zod";

// The library as the person can see it (public exercises and their own), in the shape the routine importer matches against.

export const catalogRowSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  created_by: z.uuid().nullable(),
  // The starting measure and load rule of the exercise (ADR 0028). Read as unknown and checked by readExerciseDefaults
  default_measure: z.unknown().optional(),
  default_load_rule: z.unknown().optional(),
  exercise_translations: z.array(z.object({ locale: z.string(), name: z.string() })),
});

/** The columns to select, with the translations */
export const CATALOG_COLUMNS = "id, slug, created_by, default_measure, default_load_rule, exercise_translations(locale, name)";
/** The most exercises read. The public library has a few dozen and a person adds their own one by one. */
export const CATALOG_LIMIT = 1000;

/** A library exercise with its name in each language, for the screens that show it. */
export type CatalogEntry = CatalogExercise & { labels: { es?: string; en?: string } };

export function toCatalog(data: unknown, userId: string): CatalogEntry[] {
  return z
    .array(catalogRowSchema)
    .parse(data ?? [])
    .map((row) => {
      const labels: CatalogEntry["labels"] = {};
      for (const translation of row.exercise_translations) {
        if (translation.locale === "es") labels.es = translation.name;
        if (translation.locale === "en") labels.en = translation.name;
      }
      return { id: row.id, slug: row.slug, names: row.exercise_translations.map((translation) => translation.name), own: row.created_by === userId, labels, defaults: readExerciseDefaults(row) };
    });
}

/** The name to show for an entry in the language of the person, English when that translation is missing */
export function catalogName(entry: Pick<CatalogEntry, "labels" | "slug">, locale: string): string {
  return (locale === "es" ? entry.labels.es : entry.labels.en) ?? entry.labels.en ?? entry.labels.es ?? entry.slug;
}
