import type { DefaultsByKey, ExerciseDefaultValues } from "./exercise-defaults";
import type { ExerciseCategory, NewExercise, SectionKind } from "./program";
import type { ImportExercise, ProgramImport } from "./program-import";
import { lineKey, normalizeName, PROGRAM_IMPORT_MAX_NEW_EXERCISES } from "./program-import";

// Matches the exercises of a routine file with the library the person can see. A name that is not in the library is listed for
// the person to pick one or to create it as their own exercise: nothing is matched by guess and nothing is created silently.

/** An exercise the person can see: public ones and their own. `names` are its names in every language. */
export type CatalogExercise = {
  id: string;
  slug: string;
  names: string[];
  own: boolean;
  /** Default measure and load rule of the exercise (ADR 0028). Only a starting point for a line the file does not say */
  defaults?: ExerciseDefaultValues;
};

/** An exercise the file uses, once, however many lines name it. */
export type ExerciseRef = {
  key: string;
  /** The text shown to the person: the name of the file, or its slug */
  label: string;
  /** The slug the file gave, null when it gave a name */
  slug: string | null;
  /** The category a created exercise would get, from the first block that uses it */
  category: ExerciseCategory;
  /** Lines of the file that use it */
  lines: number;
  /** True when at least one line prescribes a percent of the 1RM */
  usesPercent: boolean;
};

const categoryOfSection: Record<SectionKind, ExerciseCategory> = {
  warmup: "mobility",
  plyometric: "plyometric",
  strength: "strength",
  core: "core",
  sprint: "sprint",
  neck: "neck",
  mobility: "mobility",
};

/** Every distinct exercise of the file with how it is used, in order of appearance. */
export function exerciseRefs(doc: ProgramImport): ExerciseRef[] {
  const refs = new Map<string, ExerciseRef>();
  for (const session of doc.sessions) {
    for (const section of session.sections) {
      for (const line of section.exercises) {
        const key = lineKey(line);
        const known = refs.get(key);
        if (known) {
          known.lines++;
          known.usesPercent ||= line.loadType === "percent_1rm";
          continue;
        }
        refs.set(key, {
          key,
          label: refLabel(line),
          slug: line.exercise ?? null,
          category: categoryOfSection[section.kind],
          lines: 1,
          usesPercent: line.loadType === "percent_1rm",
        });
      }
    }
  }
  return [...refs.values()];
}

const refLabel = (line: ImportExercise) => line.name ?? line.exercise ?? "";

/** What the person decided for an exercise that is not in the library: use this one, or create it as their own. */
export type Decision = { action: "use"; exerciseId: string } | { action: "create" };
/** Decisions by the key of the exercise */
export type Decisions = Record<string, Decision>;

export type Suggestion = { id: string; slug: string; name: string };
export type UnknownExercise = ExerciseRef & { suggestions: Suggestion[] };

export type MatchResult = {
  /** Key to library id, for what was found without asking */
  matched: Map<string, string>;
  unknown: UnknownExercise[];
};

const tokens = (value: string) => normalizeName(value).split(" ").filter((token) => token.length >= 3);

/** Library entries that share words with the name. They are suggestions the person confirms, never an automatic match. */
function suggest(label: string, catalog: readonly CatalogExercise[]): Suggestion[] {
  const wanted = new Set(tokens(label));
  if (wanted.size === 0) return [];
  const scored: { score: number; item: Suggestion }[] = [];
  for (const entry of catalog) {
    let best = 0;
    let bestName = entry.names[0] ?? entry.slug;
    for (const name of entry.names) {
      const own = tokens(name);
      if (own.length === 0) continue;
      const shared = own.filter((token) => wanted.has(token)).length;
      const score = shared / (own.length + wanted.size - shared);
      if (score > best) {
        best = score;
        bestName = name;
      }
    }
    if (best > 0) scored.push({ score: best + (entry.own ? 0.001 : 0), item: { id: entry.id, slug: entry.slug, name: bestName } });
  }
  return scored.sort((a, b) => b.score - a.score || a.item.slug.localeCompare(b.item.slug)).slice(0, 3).map((entry) => entry.item);
}

/**
 * Looks every exercise of the file up in the library the person can see. A slug is matched by slug. A name is matched when it
 * is the same name, ignoring case and accents, as the name of a library exercise in any language or as its slug written with
 * spaces. When the own exercise of the person and a public one answer to the same name, the own one wins.
 */
export function matchExercises(refs: readonly ExerciseRef[], catalog: readonly CatalogExercise[]): MatchResult {
  const bySlug = new Map<string, CatalogExercise>();
  const byName = new Map<string, CatalogExercise>();
  const keep = (map: Map<string, CatalogExercise>, key: string, entry: CatalogExercise) => {
    const current = map.get(key);
    if (!current || (entry.own && !current.own)) map.set(key, entry);
  };
  for (const entry of catalog) {
    keep(bySlug, entry.slug, entry);
    keep(byName, normalizeName(entry.slug), entry);
    for (const name of entry.names) keep(byName, normalizeName(name), entry);
  }

  const matched = new Map<string, string>();
  const unknown: UnknownExercise[] = [];
  for (const ref of refs) {
    const found = ref.slug !== null ? bySlug.get(ref.slug) : byName.get(ref.key.slice("name:".length));
    if (found) matched.set(ref.key, found.id);
    else unknown.push({ ...ref, suggestions: suggest(ref.label, catalog) });
  }
  return { matched, unknown };
}

/**
 * The defaults of the exercise each key of the file resolved to, for the keys whose exercise has at least one. A key that creates a
 * new exercise has no id yet and so no defaults.
 */
export function defaultsForKeys(ids: ReadonlyMap<string, string>, catalog: readonly CatalogExercise[]): DefaultsByKey {
  const byId = new Map(catalog.map((entry) => [entry.id, entry.defaults] as const));
  const result = new Map<string, ExerciseDefaultValues>();
  for (const [key, id] of ids) {
    const defaults = byId.get(id);
    if (defaults && (defaults.measure !== null || defaults.loadRule !== null)) result.set(key, defaults);
  }
  return result;
}

// ---------- decisions into ids and new exercises ----------

export type Resolution = {
  /** Key to library id, for every exercise that has one */
  ids: Map<string, string>;
  newExercises: NewExercise[];
  /** Keys that still have no answer, or whose answer is not valid */
  unresolved: string[];
};

/** A slug made from a name: lowercase letters, numbers and dashes, up to 60 characters. */
export function slugFromName(name: string): string {
  const base = normalizeName(name).replace(/ /g, "-").slice(0, 60).replace(/^-+|-+$/g, "");
  return base || "exercise";
}

/**
 * A slug for a new private exercise: the one of `slugFromName` and, when a visible exercise already has it, the same with `-2`, `-3`
 * and so on, up to 80 characters. `taken` holds every slug the person can see (public ones, and their own: a private slug is unique per
 * owner and a public one is unique among public ones, so the new slug must avoid both). The importer and the library screen use this one rule.
 */
export function uniqueExerciseSlug(name: string, taken: ReadonlySet<string>): string {
  const base = slugFromName(name);
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base.slice(0, 56)}-${n}`;
  return slug;
}

/**
 * Puts the matches and the decisions together. A "use" decision must point to an exercise of the library the person can see.
 * A "create" decision makes a new private exercise with the name of the file, a slug that no visible exercise has, and the
 * category of the first block that uses it. The same name is created once however many lines use it.
 */
export function resolveExercises(unknown: readonly UnknownExercise[], matched: ReadonlyMap<string, string>, decisions: Decisions, catalog: readonly CatalogExercise[]): Resolution {
  const ids = new Map(matched);
  const visible = new Set(catalog.map((entry) => entry.id));
  const taken = new Set(catalog.map((entry) => entry.slug));
  const newExercises: NewExercise[] = [];
  const unresolved: string[] = [];

  for (const ref of unknown) {
    const decision = Object.hasOwn(decisions, ref.key) ? decisions[ref.key] : undefined;
    if (decision?.action === "use" && visible.has(decision.exerciseId)) {
      ids.set(ref.key, decision.exerciseId);
    } else if (decision?.action === "create" && newExercises.length < PROGRAM_IMPORT_MAX_NEW_EXERCISES) {
      const slug = uniqueExerciseSlug(ref.label, taken);
      taken.add(slug);
      const name = ref.label.slice(0, 120);
      newExercises.push({ key: ref.key, slug, category: ref.category, nameEs: name, nameEn: name });
    } else {
      unresolved.push(ref.key);
    }
  }
  return { ids, newExercises, unresolved };
}
