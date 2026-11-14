import { programPlanPayload } from "./program";
import type { CatalogExercise, Decisions } from "./program-import-match";
import { defaultsForKeys, exerciseRefs, matchExercises, resolveExercises } from "./program-import-match";
import type { ImportIssue, ImportLocale } from "./program-import-parse";
import { parseRoutineText } from "./program-import-parse";
import { countPlan } from "./program-import-preview";
import { expandParsedImport, PROGRAM_PLAN_MAX_BYTES, utf8Length } from "./program-import";

// Everything the server does before it calls the database, in one place: read the text, match the exercises with the library the
// person can see, apply their decisions and build the payload of create_program. It never trusts what the screen already did.

export type PrepareResult =
  | {
      ok: true;
      name: string;
      goal: string | null;
      payload: ReturnType<typeof programPlanPayload>;
      counts: { weeks: number; sessions: number; lines: number; newExercises: number };
    }
  | { ok: false; reason: "invalid_file"; errors: ImportIssue[] }
  | { ok: false; reason: "unresolved"; keys: string[] }
  | { ok: false; reason: "invalid_plan" }
  | { ok: false; reason: "too_large" };

export function prepareImport(source: string, locale: ImportLocale, catalog: readonly CatalogExercise[], decisions: Decisions): PrepareResult {
  const parsed = parseRoutineText(source, locale);
  if (!parsed.ok) return { ok: false, reason: "invalid_file", errors: parsed.errors };

  const { matched, unknown } = matchExercises(exerciseRefs(parsed.doc), catalog);
  const resolution = resolveExercises(unknown, matched, decisions, catalog);
  if (resolution.unresolved.length > 0) return { ok: false, reason: "unresolved", keys: resolution.unresolved };

  const { name, goal, plan } = expandParsedImport(parsed.doc, defaultsForKeys(resolution.ids, catalog));
  let payload: ReturnType<typeof programPlanPayload>;
  try {
    payload = programPlanPayload(plan, resolution.ids, resolution.newExercises);
  } catch {
    // The schema of the file already holds the ranges, so this is a bug of ours and not a problem of the file
    return { ok: false, reason: "invalid_plan" };
  }
  // The database check on the stored jsonb is the authoritative one, this is an early and close estimate in bytes
  if (utf8Length(JSON.stringify(payload)) > PROGRAM_PLAN_MAX_BYTES) return { ok: false, reason: "too_large" };

  const counts = countPlan(plan);
  return { ok: true, name, goal, payload, counts: { weeks: plan.weeks.length, sessions: counts.sessions, lines: counts.lines, newExercises: resolution.newExercises.length } };
}
