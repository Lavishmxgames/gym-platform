import { z } from "zod";
import type { PlannedExercise, PlannedSection, PlannedWeek, PlannedWorkout, PrescriptionMeasure, ProgramPlan } from "./program";
import { loadRules, planSlugs, programPlanPayload, phaseKinds, prescriptionMeasures, PROGRAM_GOAL_MAX, PROGRAM_NAME_MAX, sectionKinds, workoutKinds } from "./program";

// A program import file: the structure of a session is written once, the 13 week progression is a table.
// The repository only holds this format and a made up example. The real file of a person (weights, percents of their
// own plan, notes) lives in a git ignored local folder and is loaded only into the account of its owner.
// Limits match the database caps (see docs/programs.md), so a file that passes here cannot hit a cap by surprise.

export const PROGRAM_IMPORT_VERSION = 1;
/** The database function refuses a plan above this many bytes, so the importer refuses it first with a clear message. */
export const PROGRAM_PLAN_MAX_BYTES = 200_000;

const LIMITS = { weeks: 60, sessionsPerWeek: 14, sectionsPerSession: 12, linesPerSection: 30 } as const;
const REPS_CEILING: Record<PrescriptionMeasure, number> = { reps: 200, seconds: 3600, meters: 2000 };

const text = (max: number) => z.string().trim().min(1).max(max);
const slug = z.string().min(1).max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "use the slug of the exercise library, lowercase with dashes");
const int = (min: number, max: number) => z.number().int().min(min).max(max);

/** What one exercise asks for in one week. Which load field is required depends on the load type of the exercise. */
export const progressionStepSchema = z
  .object({
    sets: int(1, 100),
    // One number, or a range [min, max]. The unit is the measure of the exercise
    reps: z.union([int(1, 3600), z.tuple([int(1, 3600), int(1, 3600)])]),
    percent1rm: z.number().gt(0).max(120).optional(),
    fixedKg: z.number().min(0).max(2000).optional(),
    rpe: z.number().min(1).max(10).optional(),
    restSeconds: int(0, 7200).optional(),
  })
  .strict();
export type ProgressionStep = z.infer<typeof progressionStepSchema>;

export const importExerciseSchema = z
  .object({
    exercise: slug,
    loadType: z.enum(["percent_1rm", "fixed_kg", "bodyweight", "rpe"]),
    measure: z.enum(prescriptionMeasures).default("reps"),
    perSide: z.boolean().default(false),
    loadRule: z.enum(loadRules).default("total"),
    // Name of a table in `progressions`
    progression: text(60),
  })
  .strict();
export type ImportExercise = z.infer<typeof importExerciseSchema>;

export const importSectionSchema = z
  .object({
    label: text(120),
    kind: z.enum(sectionKinds),
    durationMinutes: int(1, 600).nullish(),
    exercises: z.array(importExerciseSchema).max(LIMITS.linesPerSection),
  })
  .strict();

export const importSessionSchema = z
  .object({
    weekday: int(1, 7),
    title: text(120),
    kind: z.enum(workoutKinds).default("gym"),
    sections: z.array(importSectionSchema).max(LIMITS.sectionsPerSession),
  })
  .strict();

export const importPhaseSchema = z
  .object({ name: text(120), kind: z.enum(phaseKinds), firstWeek: int(1, LIMITS.weeks), lastWeek: int(1, LIMITS.weeks) })
  .strict();

export const programImportSchema = z
  .object({
    version: z.literal(PROGRAM_IMPORT_VERSION),
    name: text(PROGRAM_NAME_MAX),
    goal: z.string().trim().max(PROGRAM_GOAL_MAX).nullish(),
    // Number of weeks of the program, for example 13
    weeks: int(1, LIMITS.weeks),
    phases: z.array(importPhaseSchema).max(LIMITS.weeks).default([]),
    // Core work level of each week from 1 to 10, one entry per week, null where it does not apply
    coreLevels: z.array(int(1, 10).nullable()).max(LIMITS.weeks).optional(),
    // Note of each week, one entry per week
    weekNotes: z.array(z.string().trim().max(1000).nullable()).max(LIMITS.weeks).optional(),
    sessions: z.array(importSessionSchema).min(1).max(LIMITS.sessionsPerWeek),
    // Progression tables: name to one step per week, null when the exercise is not done that week
    progressions: z.record(z.string().min(1).max(60).refine((key) => key === key.trim(), "no spaces at the start or end of a table name"), z.array(progressionStepSchema.nullable()).min(1).max(LIMITS.weeks)),
  })
  .strict()
  .superRefine((doc, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });

    if (doc.coreLevels && doc.coreLevels.length !== doc.weeks) issue(["coreLevels"], `needs ${doc.weeks} entries, one per week`);
    if (doc.weekNotes && doc.weekNotes.length !== doc.weeks) issue(["weekNotes"], `needs ${doc.weeks} entries, one per week`);

    let previousLast = 0;
    doc.phases.forEach((phase, index) => {
      if (phase.firstWeek > phase.lastWeek) issue(["phases", index], "firstWeek is after lastWeek");
      if (phase.lastWeek > doc.weeks) issue(["phases", index, "lastWeek"], "the phase ends after the last week");
      if (phase.firstWeek !== previousLast + 1) issue(["phases", index, "firstWeek"], `must start at week ${previousLast + 1}, phases are in order with no gap or overlap`);
      previousLast = phase.lastWeek;
    });
    if (doc.phases.length > 0 && previousLast !== doc.weeks) issue(["phases"], `phases must cover every week up to ${doc.weeks}`);

    for (const [name, steps] of Object.entries(doc.progressions)) {
      if (steps.length !== doc.weeks) issue(["progressions", name], `needs ${doc.weeks} entries, one per week`);
    }

    const weekdays = new Set<number>();
    doc.sessions.forEach((session, s) => {
      if (weekdays.has(session.weekday)) issue(["sessions", s, "weekday"], "two sessions on the same weekday");
      weekdays.add(session.weekday);
      session.sections.forEach((section, c) => {
        section.exercises.forEach((exercise, e) => {
          const path = ["sessions", s, "sections", c, "exercises", e];
          const steps = Object.hasOwn(doc.progressions, exercise.progression) ? doc.progressions[exercise.progression] : undefined;
          if (!steps) return issue([...path, "progression"], `unknown progression "${exercise.progression}"`);
          steps.forEach((step, week) => {
            if (!step) return;
            const where = ["progressions", exercise.progression, week];
            const [min, max] = Array.isArray(step.reps) ? step.reps : [step.reps, step.reps];
            if (min > max) issue([...where, "reps"], "the minimum is above the maximum");
            if (max > REPS_CEILING[exercise.measure]) issue([...where, "reps"], `above ${REPS_CEILING[exercise.measure]} for ${exercise.measure}`);
            if (exercise.loadType === "percent_1rm" && step.percent1rm === undefined) issue(where, "percent_1rm needs percent1rm");
            if (exercise.loadType === "fixed_kg" && step.fixedKg === undefined) issue(where, "fixed_kg needs fixedKg");
            if (exercise.loadType === "rpe" && step.rpe === undefined) issue(where, "rpe needs rpe");
          });
        });
      });
    });
  });
export type ProgramImport = z.infer<typeof programImportSchema>;
export type ProgramImportInput = z.input<typeof programImportSchema>;

export type ExpandedProgram = { name: string; goal: string | null; plan: ProgramPlan };

const DEFAULT_REST_SECONDS = 60;

/**
 * Expands the validated file into the plan that `programPlanPayload` and `create_program` read: one week per
 * week of the table, every session repeated in each week with the numbers of that week. Loads stay as percent of
 * the one rep max, no weight in kilograms is computed here.
 */
export function expandProgramImport(input: unknown): ExpandedProgram {
  const doc = programImportSchema.parse(input);

  const weeks: PlannedWeek[] = Array.from({ length: doc.weeks }, (_, index) => {
    const weekNumber = index + 1;
    const phaseIndex = doc.phases.findIndex((phase) => phase.firstWeek <= weekNumber && weekNumber <= phase.lastWeek);
    const workouts: PlannedWorkout[] = doc.sessions.map((session) => {
      const sections: PlannedSection[] = session.sections.map((section, c) => {
        const exercises: PlannedExercise[] = [];
        for (const line of section.exercises) {
          const step = Object.hasOwn(doc.progressions, line.progression) ? doc.progressions[line.progression]?.[index] : undefined;
          if (!step) continue;
          const [repsMin, repsMax] = Array.isArray(step.reps) ? step.reps : [step.reps, step.reps];
          exercises.push({
            slug: line.exercise,
            position: exercises.length + 1,
            sets: step.sets,
            repsMin,
            repsMax,
            loadType: line.loadType,
            percent1rm: line.loadType === "percent_1rm" ? (step.percent1rm ?? null) : null,
            fixedKg: line.loadType === "fixed_kg" ? (step.fixedKg ?? null) : null,
            targetRpe: line.loadType === "rpe" ? (step.rpe ?? null) : null,
            restSeconds: step.restSeconds ?? DEFAULT_REST_SECONDS,
            measure: line.measure,
            perSide: line.perSide,
            loadRule: line.loadRule,
          });
        }
        return { position: c + 1, label: section.label, kind: section.kind, durationMinutes: section.durationMinutes ?? null, exercises };
      });
      return { weekday: session.weekday, title: session.title, kind: session.kind, sections };
    });
    return {
      weekNumber,
      phaseIndex: phaseIndex < 0 ? 0 : phaseIndex,
      notes: doc.weekNotes?.[index] ?? null,
      coreLevel: doc.coreLevels?.[index] ?? null,
      workouts,
    };
  });

  const plan: ProgramPlan = {
    phases: doc.phases.map((phase) => ({ name: phase.name, kind: phase.kind, firstWeek: phase.firstWeek, lastWeek: phase.lastWeek })),
    weeks,
  };
  return { name: doc.name, goal: doc.goal ? doc.goal : null, plan };
}

/** The part of a database connection the importer needs. The connection must already act as the owner of the program. */
export type ImportDb = {
  query<T extends object>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
};

export type ImportResult = { programId: string; weeks: number; sessions: number; lines: number };

/** Length in UTF-8 bytes, counted by hand because this package does not load the DOM or Node type libraries */
function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      // A surrogate pair is one character of four bytes
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

/**
 * Loads a program file into the account the connection acts as. Nothing here picks the owner: the database function
 * `create_program` uses the signed in person, applies row level security, the checks and the caps, and builds
 * everything or nothing. The file is validated first and every exercise must exist in the library visible to the person.
 */
export async function importProgram(db: ImportDb, input: unknown): Promise<ImportResult> {
  const { name, goal, plan } = expandProgramImport(input);

  const slugs = planSlugs(plan);
  const found = await db.query<{ id: string; slug: string }>(
    // A private slug equal to a public one is ambiguous: the own exercise of the person wins, always
    `SELECT DISTINCT ON (slug) id, slug FROM public.exercises
      WHERE slug = ANY($1::text[]) AND (is_public OR created_by = (SELECT auth.uid()))
      ORDER BY slug, (created_by = (SELECT auth.uid())) DESC NULLS LAST, id`,
    [slugs],
  );
  const ids = new Map(found.rows.map((row) => [row.slug, row.id]));
  const missing = slugs.filter((slug) => !ids.has(slug));
  if (missing.length > 0) throw new Error(`unknown exercises, nothing was imported: ${missing.join(", ")}`);

  const json = JSON.stringify(programPlanPayload(plan, ids));
  // The database check on the stored jsonb is the authoritative one, this is an early and close estimate in bytes
  const bytes = utf8Length(json);
  if (bytes > PROGRAM_PLAN_MAX_BYTES) throw new Error(`the plan is about ${bytes} bytes, the limit is ${PROGRAM_PLAN_MAX_BYTES}`);

  const created = await db.query<{ id: string }>("SELECT public.create_program($1, $2, $3::jsonb) AS id", [name, goal, json]);
  const programId = created.rows[0]?.id;
  if (!programId) throw new Error("the database did not return a program id");

  const sessions = plan.weeks.reduce((total, week) => total + week.workouts.length, 0);
  const lines = plan.weeks.reduce((total, week) => total + week.workouts.reduce((n, w) => n + w.sections.reduce((m, s) => m + s.exercises.length, 0), 0), 0);
  return { programId, weeks: plan.weeks.length, sessions, lines };
}
