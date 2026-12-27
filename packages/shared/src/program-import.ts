import { z } from "zod";
import type { PlannedExercise, PlannedSection, PlannedWeek, PlannedWorkout, ProgramPlan } from "./program";
import { readExerciseDefaults, resolveLineDefaults, type DefaultsByKey, type ExerciseDefaultValues } from "./exercise-defaults";
import type { PlannedGroup } from "./program-groups";
import { GROUP_LABEL, GROUP_MAX_LINES, GROUP_MAX_REST_SECONDS, GROUP_MAX_ROUNDS } from "./program-groups";
import { loadRules, MEASURE_CEILING, planSlugs, programPlanPayload, phaseKinds, prescriptionMeasures, PROGRAM_GOAL_MAX, PROGRAM_NAME_MAX, sectionKinds, workoutKinds } from "./program";

// A program import file: the structure of a session is written once, the week by week progression is a table or a fixed step.
// The repository only holds this format and made up examples. The real file of a person (weights, percents of their
// own plan, notes) lives in a git ignored local folder or in the screen of the app, and is loaded only into the account of its owner.
// Limits match the database caps (see docs/programs.md), so a file that passes here cannot hit a cap by surprise.
// Version 1 grew in issue 140 (ADR 0016) with fields that are all optional, so every file that was valid stays valid:
// exercises by name, a fixed step for every week, free text prescriptions, cues, units, equipment, bar weight, week labels,
// running kilometers and the weeks a session or a block applies to.
// Issue 146 (ADR 0022) added groups of exercises done back to back, again with optional fields only: a block may declare `groups`
// (a letter, the rounds they share and the one rest after each round) and a line may say `group: "A"`. The number of the line
// inside the group (A1, A2) is the order of the lines in the block, it is never written.

export const PROGRAM_IMPORT_VERSION = 1;
/** The database function refuses a plan above this many bytes (migration 0027), so the importer refuses it first with a clear message. */
export const PROGRAM_PLAN_MAX_BYTES = 600_000;
/** The biggest file the importer reads. A 13 week block with 70 lines a day set is about 30 KB, this is more than six times that. */
export const PROGRAM_IMPORT_MAX_BYTES = 200_000;
/** The database caps a program at 3000 lines, counted after the weeks are expanded. */
export const PROGRAM_IMPORT_MAX_LINES = 3000;
/** The most private exercises one import can create, the same limit as the database function. */
export const PROGRAM_IMPORT_MAX_NEW_EXERCISES = 200;

export const IMPORT_LIMITS = { weeks: 60, sessionsPerWeek: 14, sectionsPerSession: 12, linesPerSection: 30 } as const;
const LIMITS = IMPORT_LIMITS;

/** Names that would touch the prototype of an object if a file used them as a table name */
const RESERVED_NAMES = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Text is data and never code, and it has to be storable: PostgreSQL cannot hold a NUL character in text or jsonb, and
 * other control characters, line separators and the characters that reorder text (bidirectional overrides, which hide what a
 * line really says) have no place in a routine. Tab, line feed and carriage return are allowed.
 */
export function hasUnsafeCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (isUnsafeCode(code)) return true;
    // A surrogate must come in a pair. A lone one is not valid text and PostgreSQL cannot store it
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      if (isTagPair(code, next)) return true;
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

/**
 * A surrogate pair in the Unicode tag block (U+E0000 to U+E007F). Those characters draw nothing but a language model reads them as plain letters, so they
 * can carry hidden instructions (ASCII smuggling, docs/prompt-injection.md). Nothing in a routine needs them.
 */
function isTagPair(high: number, low: number): boolean {
  return high === 0xdb40 && low >= 0xdc00 && low <= 0xdc7f;
}

/** One UTF-16 unit that is never accepted: controls, invisible characters and the ones that reorder text */
function isUnsafeCode(code: number): boolean {
  if (code < 0x20) return code !== 0x09 && code !== 0x0a && code !== 0x0d;
  if (code >= 0x7f && code <= 0x9f) return true;
  // Arabic letter mark, zero width characters, left to right and right to left marks, word joiner, line and paragraph separators
  if (code === 0x061c || (code >= 0x200b && code <= 0x200f) || code === 0x2028 || code === 0x2029 || code === 0x2060 || code === 0xfeff) return true;
  // Invisible math operators and the deprecated format controls: they draw nothing and no routine needs them
  if ((code >= 0x2061 && code <= 0x2064) || (code >= 0x206a && code <= 0x206f)) return true;
  return (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);
}

/** The text without the characters that `hasUnsafeCharacters` refuses, for text of a file that is shown in a message or a list. */
export function stripUnsafeCharacters(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (isUnsafeCode(code) && code !== 0x09 && code !== 0x0a && code !== 0x0d) continue;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        if (!isTagPair(code, next)) out += value[i]! + value[i + 1]!;
        i++;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) continue;
    out += value[i]!;
  }
  return out;
}

const safe = (value: string) => !hasUnsafeCharacters(value);
const UNSAFE = { error: "unsafe characters", params: { code: "unsafe_text" } } as const;

const text = (max: number) => z.string().trim().min(1).max(max).refine(safe, UNSAFE);
const optionalText = (max: number) => z.string().trim().max(max).refine(safe, UNSAFE);
const slug = z.string().min(1).max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "use the slug of the exercise library, lowercase with dashes");
const int = (min: number, max: number) => z.number().int().min(min).max(max);

type Path = (string | number)[];
type Ctx = { addIssue(issue: { code: "custom"; path: Path; message: string; params: Record<string, unknown> }): void };
/** A problem with a code, so the parser can write it in Spanish or English. The message stays in English for the logs. */
function problem(ctx: Ctx, path: Path, code: string, message: string, values: Record<string, string | number> = {}) {
  ctx.addIssue({ code: "custom", path, message, params: { code, ...values } });
}

/** Only an outer bound, five digits. The ceiling of each measure is checked with the measure of the exercise, so the message names the right one */
const AMOUNT_TYPED_MAX = 99999;

/** What one exercise asks for in one week. Which load field is required depends on the load type of the exercise. */
export const progressionStepSchema = z
  .object({
    sets: int(1, 100).optional(),
    // One number, or a range [min, max]. The unit is the measure of the exercise
    reps: z.union([int(1, AMOUNT_TYPED_MAX), z.tuple([int(1, AMOUNT_TYPED_MAX), int(1, AMOUNT_TYPED_MAX)])]).optional(),
    // Free text prescription for what is not sets of reps, for example "10 min", "5 x 40 m @ 130 kg" or "as available"
    text: text(120).optional(),
    percent1rm: z.number().gt(0).max(120).optional(),
    // The load in kilograms. On a bodyweight exercise it is the load added to the body (a dip belt, a vest)
    fixedKg: z.number().min(0).max(2000).optional(),
    rpe: z.number().min(1).max(10).optional(),
    restSeconds: int(0, 7200).optional(),
  })
  .strict()
  .superRefine((step, ctx) => {
    if ((step.sets === undefined) !== (step.reps === undefined)) problem(ctx, [], "sets_reps_together", "sets and reps go together");
    else if (step.sets === undefined && step.text === undefined) problem(ctx, [], "step_empty", "a step needs sets and reps, or a text");
  });
export type ProgressionStep = z.infer<typeof progressionStepSchema>;

const loadTypes = ["percent_1rm", "fixed_kg", "bodyweight", "rpe"] as const;

/** One capital letter. A plain regex check would answer with the wording of the slug rule, so it has its own code. */
const groupLabel = z.string().refine((value) => GROUP_LABEL.test(value), { error: "the label of a group is one letter from A to Z", params: { code: "group_label_bad" } });

/** A group of a block: done back to back, `rounds` times, with one rest after each round. Its lines say `group` with the same letter. */
export const importGroupSchema = z
  .object({
    label: groupLabel,
    // The sets the lines of the group share
    rounds: int(1, GROUP_MAX_ROUNDS),
    // The one rest after finishing a round, in seconds
    restSeconds: int(0, GROUP_MAX_REST_SECONDS).optional(),
  })
  .strict();
export type ImportGroup = z.infer<typeof importGroupSchema>;

export const importExerciseSchema = z
  .object({
    // The slug of an exercise of the library
    exercise: slug.optional(),
    // Or the name of the exercise as the person writes it. It is matched with the library in the preview and never invented
    name: text(120).optional(),
    loadType: z.enum(loadTypes).default("bodyweight"),
    // Not said means "use the default of the exercise" (issue 143, ADR 0028), then reps and total
    measure: z.enum(prescriptionMeasures).optional(),
    perSide: z.boolean().default(false),
    loadRule: z.enum(loadRules).optional(),
    // Name of a table in `progressions`: one step per week
    progression: text(60).optional(),
    // Or one step that is the same in every week
    fixed: progressionStepSchema.optional(),
    // How the amount is read, for example "per leg" or "rest 2-3 min"
    unit: text(120).optional(),
    // The coaching cue of the line
    cue: text(500).optional(),
    equipment: text(80).optional(),
    // The weight of the bar when the load is the total weight with the bar, for example 20 for an olympic bar
    barKg: z.number().gt(0).max(100).optional(),
    // The letter of the group of the block this line belongs to, declared in `groups` of the block
    group: groupLabel.optional(),
  })
  .strict()
  .superRefine((line, ctx) => {
    if (line.exercise === undefined && line.name === undefined) problem(ctx, [], "line_needs_exercise", "a line needs exercise (a slug) or name");
    if ((line.progression === undefined) === (line.fixed === undefined)) problem(ctx, [], "line_needs_one_source", "a line needs exactly one of progression and fixed");
    if (line.name !== undefined && normalizeName(line.name) === "") problem(ctx, ["name"], "name_unreadable", "the name needs letters or numbers");
    // The weight of a bar means "the load is the total with the bar": it contradicts a bodyweight line and any other load rule
    if (line.barKg !== undefined && ((line.loadRule ?? "total") !== "total" || line.loadType === "bodyweight")) problem(ctx, ["barKg"], "bar_needs_total", "barKg only goes with the load rule total and a load that is not bodyweight");
  });
export type ImportExercise = z.infer<typeof importExerciseSchema>;

const weekList = z.array(int(1, LIMITS.weeks)).min(1).max(LIMITS.weeks);

export const importSectionSchema = z
  .object({
    label: text(120),
    kind: z.enum(sectionKinds),
    durationMinutes: int(1, 600).nullish(),
    // The weeks this block is done in, all of them when it is left out
    weeks: weekList.optional(),
    // Groups of exercises done back to back (superset, triset, circuit), at most one per two lines of the block
    groups: z.array(importGroupSchema).max(Math.floor(LIMITS.linesPerSection / 2)).optional(),
    exercises: z.array(importExerciseSchema).max(LIMITS.linesPerSection),
  })
  .strict();

export const importSessionSchema = z
  .object({
    weekday: int(1, 7),
    title: text(120),
    kind: z.enum(workoutKinds).default("gym"),
    weeks: weekList.optional(),
    sections: z.array(importSectionSchema).max(LIMITS.sectionsPerSession),
  })
  .strict();

type ImportSection = z.infer<typeof importSectionSchema>;
type ImportSession = z.infer<typeof importSessionSchema>;

export const importPhaseSchema = z
  .object({ name: text(120), kind: z.enum(phaseKinds), firstWeek: int(1, LIMITS.weeks), lastWeek: int(1, LIMITS.weeks) })
  .strict();

export const programImportSchema = z
  .object({
    version: z.literal(PROGRAM_IMPORT_VERSION),
    name: text(PROGRAM_NAME_MAX),
    goal: optionalText(PROGRAM_GOAL_MAX).nullish(),
    // Number of weeks of the program, for example 13
    weeks: int(1, LIMITS.weeks),
    phases: z.array(importPhaseSchema).max(LIMITS.weeks).default([]),
    // Core work level of each week from 1 to 10, one entry per week, null where it does not apply
    coreLevels: z.array(int(1, 10).nullable()).max(LIMITS.weeks).optional(),
    // Note of each week, one entry per week
    weekNotes: z.array(optionalText(1000).nullable()).max(LIMITS.weeks).optional(),
    // Label of each week as written by the person, for example the dates, one entry per week
    weekLabels: z.array(optionalText(60).nullable()).max(LIMITS.weeks).optional(),
    // Kilometers of running planned for each week, one entry per week
    weekRunKm: z.array(z.number().min(0).max(500).nullable()).max(LIMITS.weeks).optional(),
    sessions: z.array(importSessionSchema).min(1).max(LIMITS.sessionsPerWeek),
    // Progression tables: name to one step per week, null when the exercise is not done that week
    progressions: z.record(
      z.string().min(1).max(60).refine((key) => key === key.trim(), { error: "no spaces at the start or end of a table name", params: { code: "table_name_spaces" } }).refine((key) => !RESERVED_NAMES.has(key), { error: "reserved table name", params: { code: "table_name_reserved" } }).refine(safe, UNSAFE),
      z.array(progressionStepSchema.nullable()).min(1).max(LIMITS.weeks),
    ),
  })
  .strict()
  .superRefine((doc, ctx) => {
    // The checks below loop up to `weeks`. When that field is out of range the field check already reported it, and a value such as 1e15 must not
    // keep the server busy here (found in the prompt injection review, issue 36)
    if (!Number.isInteger(doc.weeks) || doc.weeks < 1 || doc.weeks > LIMITS.weeks) return;
    const oneEach = (field: "coreLevels" | "weekNotes" | "weekLabels" | "weekRunKm") => {
      const list = doc[field];
      if (list && list.length !== doc.weeks) problem(ctx, [field], "one_per_week", `needs ${doc.weeks} entries, one per week`, { count: doc.weeks });
    };
    oneEach("coreLevels");
    oneEach("weekNotes");
    oneEach("weekLabels");
    oneEach("weekRunKm");

    let previousLast = 0;
    doc.phases.forEach((phase, index) => {
      if (phase.firstWeek > phase.lastWeek) problem(ctx, ["phases", index], "phase_reversed", "firstWeek is after lastWeek");
      if (phase.lastWeek > doc.weeks) problem(ctx, ["phases", index, "lastWeek"], "phase_after_last_week", "the phase ends after the last week", { weeks: doc.weeks });
      if (phase.firstWeek !== previousLast + 1) problem(ctx, ["phases", index, "firstWeek"], "phase_gap", `must start at week ${previousLast + 1}, phases are in order with no gap or overlap`, { week: previousLast + 1 });
      previousLast = phase.lastWeek;
    });
    if (doc.phases.length > 0 && previousLast !== doc.weeks) problem(ctx, ["phases"], "phases_cover", `phases must cover every week up to ${doc.weeks}`, { weeks: doc.weeks });

    for (const [name, steps] of Object.entries(doc.progressions)) {
      if (steps.length !== doc.weeks) problem(ctx, ["progressions", name], "one_per_week", `needs ${doc.weeks} entries, one per week`, { count: doc.weeks });
    }

    const checkWeeks = (weeks: number[] | undefined, path: Path) => {
      if (!weeks) return;
      weeks.forEach((week, i) => {
        if (week > doc.weeks) problem(ctx, [...path, i], "week_after_last", "the week is after the last week of the program", { weeks: doc.weeks });
      });
      if (new Set(weeks).size !== weeks.length) problem(ctx, path, "weeks_repeated", "a week is listed twice");
    };

    const checkStep = (step: ProgressionStep | null, line: ImportExercise, path: Path) => {
      if (!step) return;
      if (step.reps !== undefined) {
        const [min, max] = Array.isArray(step.reps) ? step.reps : [step.reps, step.reps];
        // A measure that is not said is read as reps here: the strictest ceiling, so a default measure can only make it looser
        const measure = line.measure ?? "reps";
        const ceiling = MEASURE_CEILING[measure];
        if (min > max) problem(ctx, [...path, "reps"], "reps_reversed", "the minimum is above the maximum");
        if (max > ceiling) problem(ctx, [...path, "reps"], "reps_above_ceiling", `above ${ceiling} for ${measure}`, { ceiling, measure });
      }
      // A step that is only a text ("as available") has no numbers, so it needs no load
      if (step.sets === undefined) return;
      if (line.loadType === "percent_1rm" && step.percent1rm === undefined) problem(ctx, path, "needs_percent", "percent_1rm needs percent1rm");
      if (line.loadType === "fixed_kg" && step.fixedKg === undefined) problem(ctx, path, "needs_fixed_kg", "fixed_kg needs fixedKg");
      if (line.loadType === "rpe" && step.rpe === undefined) problem(ctx, path, "needs_rpe", "rpe needs rpe");
    };

    // Groups of a block (issue 146). The rules are those of the database (migration 0032), worded for the file: a group is declared once,
    // every line that names it is in the block, it has two to ten lines that are consecutive, its lines take the sets from the rounds
    // and have no rest of their own, and no line of it is skipped in a week the block is done
    const checkGroups = (session: ImportSession, section: ImportSection, s: number, c: number) => {
      const base: Path = ["sessions", s, "sections", c];
      const declared = new Map<string, { index: number; group: ImportGroup }>();
      (section.groups ?? []).forEach((group, index) => {
        if (!GROUP_LABEL.test(group.label)) return;
        if (declared.has(group.label)) problem(ctx, [...base, "groups", index, "label"], "group_label_twice", `the group ${group.label} is declared twice`, { label: group.label });
        else declared.set(group.label, { index, group });
      });
      const members = new Map<string, number[]>();
      section.exercises.forEach((exercise, e) => {
        if (exercise.group === undefined || !GROUP_LABEL.test(exercise.group)) return;
        if (!declared.has(exercise.group)) return problem(ctx, [...base, "exercises", e, "group"], "group_undeclared", `the group ${exercise.group} is not declared in the block`, { label: exercise.group });
        members.set(exercise.group, [...(members.get(exercise.group) ?? []), e]);
      });
      for (const [label, { index, group }] of declared) {
        const list = members.get(label) ?? [];
        if (list.length < 2) problem(ctx, [...base, "groups", index], "group_too_small", `the group ${label} needs at least two lines`, { label, count: list.length });
        if (list.length > GROUP_MAX_LINES) problem(ctx, [...base, "exercises", list[GROUP_MAX_LINES]!, "group"], "group_too_big", `the group ${label} has more than ${GROUP_MAX_LINES} lines`, { label, max: GROUP_MAX_LINES });
        const first = list[0];
        const last = list[list.length - 1];
        if (first !== undefined && last !== undefined && last - first + 1 !== list.length) {
          const between = Array.from({ length: last - first + 1 }, (_, i) => first + i).find((i) => section.exercises[i]!.group !== label);
          problem(ctx, [...base, "exercises", between ?? first], "group_not_consecutive", `the lines of the group ${label} must be consecutive`, { label });
        }
        for (const e of list) {
          const line = section.exercises[e]!;
          const where: Path = [...base, "exercises", e];
          const steps: { step: ProgressionStep | null; path: Path }[] = [];
          if (line.fixed) steps.push({ step: line.fixed, path: [...where, "fixed"] });
          if (line.progression !== undefined && Object.hasOwn(doc.progressions, line.progression)) {
            const table = doc.progressions[line.progression]!;
            let skipped: number | null = null;
            for (let week = 0; week < doc.weeks; week++) {
              if (!appliesTo(session.weeks, week + 1) || !appliesTo(section.weeks, week + 1)) continue;
              const step = table[week] ?? null;
              if (step) steps.push({ step, path: ["progressions", line.progression, week] });
              else if (skipped === null) skipped = week + 1;
            }
            if (skipped !== null) problem(ctx, [...where, "progression"], "group_line_skipped", `a line of the group ${label} is not done in week ${skipped}`, { label, week: skipped });
          }
          for (const { step, path } of steps) {
            if (step?.restSeconds !== undefined) problem(ctx, [...path, "restSeconds"], "group_line_rest", `a line in the group ${label} has no rest of its own, the group has one rest after each round`, { label });
            if (step?.sets !== undefined && step.sets !== group.rounds) problem(ctx, [...path, "sets"], "group_sets_differ", `the sets of a line in the group ${label} are its rounds (${group.rounds})`, { label, rounds: group.rounds });
          }
        }
      }
    };

    const weekdays = new Set<number>();
    doc.sessions.forEach((session, s) => {
      if (weekdays.has(session.weekday)) problem(ctx, ["sessions", s, "weekday"], "same_weekday", "two sessions on the same weekday");
      weekdays.add(session.weekday);
      checkWeeks(session.weeks, ["sessions", s, "weeks"]);
      session.sections.forEach((section, c) => {
        checkWeeks(section.weeks, ["sessions", s, "sections", c, "weeks"]);
        checkGroups(session, section, s, c);
        section.exercises.forEach((exercise, e) => {
          const path: Path = ["sessions", s, "sections", c, "exercises", e];
          if (exercise.fixed) checkStep(exercise.fixed, exercise, [...path, "fixed"]);
          if (exercise.progression === undefined) return;
          const steps = Object.hasOwn(doc.progressions, exercise.progression) ? doc.progressions[exercise.progression] : undefined;
          if (!steps) return problem(ctx, [...path, "progression"], "unknown_progression", `unknown progression "${exercise.progression}"`, { name: exercise.progression });
          steps.forEach((step, week) => checkStep(step, exercise, ["progressions", exercise.progression!, week]));
        });
      });
    });

    // The database caps a program at 3000 lines once the weeks are expanded
    const lines = countExpandedLines(doc);
    if (lines > PROGRAM_IMPORT_MAX_LINES) problem(ctx, [], "too_many_lines", `the program has ${lines} lines, the limit is ${PROGRAM_IMPORT_MAX_LINES}`, { lines, max: PROGRAM_IMPORT_MAX_LINES });
  });
export type ProgramImport = z.infer<typeof programImportSchema>;
export type ProgramImportInput = z.input<typeof programImportSchema>;

/** The step of a line in one week (0 based). Null when the line is not done that week, undefined when its table does not exist. */
function stepOf(doc: ProgramImport, line: ImportExercise, weekIndex: number): ProgressionStep | null | undefined {
  if (line.fixed) return line.fixed;
  if (line.progression === undefined || !Object.hasOwn(doc.progressions, line.progression)) return undefined;
  return doc.progressions[line.progression]?.[weekIndex] ?? null;
}

const appliesTo = (weeks: number[] | undefined, week: number) => weeks === undefined || weeks.includes(week);

/** Lines of the whole program once every week is expanded. Cheap and safe to call on a document that failed other checks. */
function countExpandedLines(doc: ProgramImport): number {
  let total = 0;
  for (let w = 0; w < doc.weeks; w++) {
    for (const session of doc.sessions) {
      if (!appliesTo(session.weeks, w + 1)) continue;
      for (const section of session.sections) {
        if (!appliesTo(section.weeks, w + 1)) continue;
        for (const line of section.exercises) if (stepOf(doc, line, w)) total++;
      }
    }
  }
  return total;
}

// ---------- names ----------

/**
 * A name made comparable: lowercase, without accents, symbols or repeated spaces. "Bíceps" and "biceps" are the same name.
 * Only used to compare, the name the person wrote is what is shown and stored.
 */
export function normalizeName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .slice(0, 120);
}

/** The key of the exercise of a line: its slug, or `name:` and the comparable name. The same key means the same exercise. */
export function lineKey(line: Pick<ImportExercise, "exercise" | "name">): string {
  return line.exercise ?? `name:${normalizeName(line.name ?? "")}`;
}

// ---------- expansion ----------

export type ExpandedProgram = { name: string; goal: string | null; plan: ProgramPlan };

/**
 * Expands the validated file into the plan that `programPlanPayload` and `create_program` read: one week per
 * week of the table, every session repeated in each week it applies to with the numbers of that week. Loads stay as percent
 * of the one rep max, no weight in kilograms is computed here. Nothing is invented: a rest the file does not give stays empty.
 */
export function expandProgramImport(input: unknown): ExpandedProgram {
  const doc = programImportSchema.parse(input);
  return expandParsedImport(doc);
}

/** The same as `expandProgramImport` for a document that already passed the schema. */
export function expandParsedImport(doc: ProgramImport, defaults?: DefaultsByKey): ExpandedProgram {
  const weeks: PlannedWeek[] = Array.from({ length: doc.weeks }, (_, index) => {
    const weekNumber = index + 1;
    const phaseIndex = doc.phases.findIndex((phase) => phase.firstWeek <= weekNumber && weekNumber <= phase.lastWeek);
    const workouts: PlannedWorkout[] = doc.sessions
      .filter((session) => appliesTo(session.weeks, weekNumber))
      .map((session) => {
        const sections: PlannedSection[] = [];
        for (const section of session.sections) {
          if (!appliesTo(section.weeks, weekNumber)) continue;
          const exercises: PlannedExercise[] = [];
          const declared = new Map((section.groups ?? []).map((group) => [group.label, group] as const));
          const taken = new Map<string, number>();
          for (const line of section.exercises) {
            const step = stepOf(doc, line, index);
            if (!step) continue;
            // The number inside the group (A1, A2) is the order of its lines in the block
            const declaration = line.group === undefined ? undefined : declared.get(line.group);
            let group: PlannedGroup | null = null;
            if (declaration) {
              const position = (taken.get(declaration.label) ?? 0) + 1;
              taken.set(declaration.label, position);
              group = { label: declaration.label, position, rounds: declaration.rounds, restSeconds: declaration.restSeconds ?? null };
            }
            exercises.push(plannedLine(line, step, exercises.length + 1, group, defaults?.get(lineKey(line))));
          }
          // A block whose lines are all skipped this week is left out, a block that was written empty (a warm up note) stays
          if (exercises.length === 0 && section.exercises.length > 0) continue;
          sections.push({ position: sections.length + 1, label: section.label, kind: section.kind, durationMinutes: section.durationMinutes ?? null, exercises });
        }
        return { weekday: session.weekday, title: session.title, kind: session.kind, sections };
      });
    return {
      weekNumber,
      phaseIndex: phaseIndex < 0 ? 0 : phaseIndex,
      notes: doc.weekNotes?.[index] || null,
      coreLevel: doc.coreLevels?.[index] ?? null,
      label: doc.weekLabels?.[index] || null,
      runKm: doc.weekRunKm?.[index] ?? null,
      workouts,
    };
  });

  const plan: ProgramPlan = {
    phases: doc.phases.map((phase) => ({ name: phase.name, kind: phase.kind, firstWeek: phase.firstWeek, lastWeek: phase.lastWeek })),
    weeks,
  };
  return { name: doc.name, goal: doc.goal ? doc.goal : null, plan };
}

function plannedLine(line: ImportExercise, step: ProgressionStep, position: number, group: PlannedGroup | null, defaults?: ExerciseDefaultValues): PlannedExercise {
  const [repsMin, repsMax] = step.reps === undefined ? [null, null] : Array.isArray(step.reps) ? step.reps : [step.reps, step.reps];
  // A bodyweight exercise with a load added to the body is stored as a fixed load that is added to the body weight
  const addedToBody = line.loadType === "bodyweight" && step.fixedKg !== undefined && step.fixedKg > 0;
  const loadType = addedToBody ? "fixed_kg" : line.loadType;
  // What the file does not say comes from the exercise (ADR 0028). What it says is never replaced
  const fromDefault: { measure?: true; loadRule?: true } = {};
  const started = resolveLineDefaults({ measure: line.measure, loadRule: line.loadRule, loadType, hasBarKg: line.barKg !== undefined }, defaults);
  // Say it when a default decided something the file did not, and it is not the usual reps and total (the case that can be misread)
  if (line.measure === undefined && started.measure !== "reps") fromDefault.measure = true;
  if (line.loadRule === undefined && !addedToBody && started.loadRule !== "total") fromDefault.loadRule = true;
  return {
    slug: lineKey(line),
    position,
    sets: step.sets ?? null,
    repsMin,
    repsMax,
    loadType,
    percent1rm: loadType === "percent_1rm" ? (step.percent1rm ?? null) : null,
    fixedKg: loadType === "fixed_kg" ? (step.fixedKg ?? null) : null,
    targetRpe: loadType === "rpe" ? (step.rpe ?? null) : null,
    // The rest of a line in a group is the rest of the group after each round
    restSeconds: group ? null : (step.restSeconds ?? null),
    measure: started.measure,
    perSide: line.perSide,
    loadRule: addedToBody ? "added_to_bodyweight" : started.loadRule,
    ...(fromDefault.measure || fromDefault.loadRule ? { fromDefault } : {}),
    ...(line.cue !== undefined ? { notes: line.cue } : {}),
    ...(step.text !== undefined ? { prescriptionText: step.text } : {}),
    ...(line.unit !== undefined ? { unitText: line.unit } : {}),
    ...(line.equipment !== undefined ? { equipment: line.equipment } : {}),
    ...(line.barKg !== undefined ? { barKg: line.barKg } : {}),
    ...(group ? { group } : {}),
  };
}

// ---------- loading with a connection ----------

/** The part of a database connection the importer needs. The connection must already act as the owner of the program. */
export type ImportDb = {
  query<T extends object>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
};

export type ImportResult = { programId: string; weeks: number; sessions: number; lines: number };

/** Length in UTF-8 bytes, counted by hand because this package does not load the DOM or Node type libraries */
export function utf8Length(text: string): number {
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
 * This path is for files that name library exercises by slug. The screen of the app also matches names and can create exercises.
 */
export async function importProgram(db: ImportDb, input: unknown): Promise<ImportResult> {
  const doc = programImportSchema.parse(input);
  // The first pass only lists the slugs. The plan is expanded again below with the defaults of the exercises (ADR 0028)
  const slugs = planSlugs(expandParsedImport(doc).plan);
  if (slugs.some((key) => key.startsWith("name:"))) throw new Error("this file names exercises instead of using slugs, import it from the app so the names can be matched");
  const found = await db.query<{ id: string; slug: string; default_measure?: unknown; default_load_rule?: unknown }>(
    // A private slug equal to a public one is ambiguous: the own exercise of the person wins, always
    `SELECT DISTINCT ON (slug) id, slug, default_measure, default_load_rule FROM public.exercises
      WHERE slug = ANY($1::text[]) AND (is_public OR created_by = (SELECT auth.uid()))
      ORDER BY slug, (created_by = (SELECT auth.uid())) DESC NULLS LAST, id`,
    [slugs],
  );
  const ids = new Map(found.rows.map((row) => [row.slug, row.id]));
  const missing = slugs.filter((slug) => !ids.has(slug));
  if (missing.length > 0) throw new Error(`unknown exercises, nothing was imported: ${missing.join(", ")}`);

  // The same rule as the app path: what the file does not say comes from the exercise, then reps and total. A line is keyed by its slug here
  const defaults = new Map<string, ExerciseDefaultValues>();
  for (const row of found.rows) {
    const values = readExerciseDefaults(row);
    if (values.measure !== null || values.loadRule !== null) defaults.set(row.slug, values);
  }
  const { name, goal, plan } = expandParsedImport(doc, defaults);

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
