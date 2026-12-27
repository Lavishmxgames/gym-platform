import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { planSlugs, programPlanPayload } from "./program";
import type { ProgramImportInput } from "./program-import";
import { expandParsedImport, expandProgramImport, importProgram, programImportSchema } from "./program-import";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const example = JSON.parse(readFileSync(join(repoRoot, "docs", "examples", "program-import.example.json"), "utf8")) as ProgramImportInput;

/** A copy of the example that a test can change without touching the others. */
type Doc = Record<string, unknown>;
const copy = (): Doc => structuredClone(example) as Doc;

/** Reads or writes a value deep in the file by a path like `progressions.squat.0.reps`, to break it on purpose. */
function at(doc: Doc, path: string): unknown {
  return path.split(".").filter(Boolean).reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], doc);
}
function put(doc: Doc, path: string, value: unknown): Doc {
  const keys = path.split(".");
  const last = keys.pop()!;
  (at(doc, keys.join(".")) as Record<string, unknown>)[last] = value;
  return doc;
}
const broken = (path: string, value: unknown) => put(copy(), path, value);

const rejects = (doc: unknown, message?: RegExp) => {
  const result = programImportSchema.safeParse(doc);
  expect(result.success).toBe(false);
  if (message && !result.success) expect(JSON.stringify(result.error.issues)).toMatch(message);
};

describe("the fictional example", () => {
  it("is valid and has 13 weeks", () => {
    const parsed = programImportSchema.parse(example);
    expect(parsed.weeks).toBe(13);
    expect(parsed.sessions).toHaveLength(3);
  });

  it("is marked as fictional and carries no body data", () => {
    const raw = readFileSync(join(repoRoot, "docs", "examples", "program-import.example.json"), "utf8");
    expect(example.goal).toMatch(/fictional/i);
    // The format has no place for a body weight, a one rep max or a date of birth, and it is strict
    expect(raw).not.toMatch(/body_?weight\\b|bodyWeightKg|oneRepMax|one_rep_max|birth|email|@/i);
    expect(programImportSchema.safeParse({ ...copy(), bodyWeightKg: 80 }).success).toBe(false);
    expect(programImportSchema.safeParse({ ...copy(), oneRepMaxes: { "back-squat": 140 } }).success).toBe(false);
  });

  it("keeps private programs out of git", () => {
    const ignore = readFileSync(join(repoRoot, ".gitignore"), "utf8").split(/\r?\n/);
    expect(ignore).toContain("programs-private/");
  });
});

describe("programImportSchema", () => {
  it("fills the defaults of a line, and leaves measure and load rule open for the exercise to supply (ADR 0028)", () => {
    const parsed = programImportSchema.parse(example);
    const line = parsed.sessions[0]!.sections[1]!.exercises[0]!;
    expect(line).toMatchObject({ perSide: false });
    expect(line.measure).toBeUndefined();
    expect(line.loadRule).toBeUndefined();
    const planned = expandParsedImport(parsed).plan.weeks[0]!.workouts[0]!.sections[1]!.exercises[0]!;
    expect(planned).toMatchObject({ measure: "reps", loadRule: "total" });
  });

  it("rejects a wrong version, unknown keys and an empty name", () => {
    rejects({ ...copy(), version: 2 });
    rejects({ ...copy(), extra: 1 });
    rejects({ ...copy(), name: "  " });
  });

  it("rejects a progression table that does not have one entry per week", () => {
    const doc = copy();
    (at(doc, "progressions.squat") as unknown[]).pop();
    rejects(doc, /needs 13 entries/);
  });

  it("rejects an exercise that points to a table that does not exist", () => {
    rejects(broken("sessions.0.sections.1.exercises.0.progression", "nope"), /unknown progression/);
  });

  it("answers with a normal issue when the table name is a property of every object", () => {
    for (const name of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      const result = programImportSchema.safeParse(broken("sessions.0.sections.1.exercises.0.progression", name));
      expect(result.success).toBe(false);
    }
    expect(() => expandProgramImport(broken("sessions.0.sections.1.exercises.0.progression", "constructor"))).toThrow();
  });

  it("rejects table names with spaces at the edges, which would overwrite each other", () => {
    const doc = copy();
    const tables = doc.progressions as Record<string, unknown>;
    tables[" squat"] = tables.squat;
    rejects(doc, /no spaces/);
  });

  it("rejects a step without the load its load type needs", () => {
    const doc = copy();
    delete (at(doc, "progressions.squat.3") as Record<string, unknown>).percent1rm;
    rejects(doc, /percent_1rm needs percent1rm/);
  });

  it("rejects values outside the ranges of the database", () => {
    const changes: [string, unknown][] = [
      ["progressions.squat.0.percent1rm", 0],
      ["progressions.squat.0.percent1rm", 121],
      ["progressions.squat.0.sets", 101],
      ["progressions.squat.0.reps", [8, 5]],
      ["progressions.squat.0.reps", 201],
      ["progressions.squat.0.restSeconds", 7201],
      ["progressions.row.0.rpe", 11],
      ["coreLevels.0", 11],
      ["sessions.0.weekday", 8],
      ["weeks", 61],
    ];
    for (const [path, value] of changes) rejects(broken(path, value));
  });

  it("allows more reps when the measure is seconds or meters, with its own ceiling", () => {
    expect(programImportSchema.safeParse(broken("progressions.plank.0.reps", 28800)).success).toBe(true);
    rejects(broken("progressions.plank.0.reps", 28801));
    // The message names the ceiling of the measure, not the one of another measure
    rejects(broken("progressions.plank.0.reps", 40000), /above 28800 for seconds/);
    expect(programImportSchema.safeParse(broken("progressions.carry.0.reps", 30000)).success).toBe(true);
    rejects(broken("progressions.carry.0.reps", 30001), /above 30000 for meters/);
    rejects(broken("progressions.squat.0.reps", 500));
  });

  it("rejects phases with a gap, an overlap or that do not cover the weeks", () => {
    rejects(broken("phases.1.firstWeek", 6), /no gap or overlap/);
    const short = copy();
    (short.phases as unknown[]).pop();
    rejects(short, /cover every week/);
    rejects(broken("phases.0.lastWeek", 5));
  });

  it("rejects two sessions on the same weekday and the wrong number of core levels", () => {
    rejects(broken("sessions.1.weekday", 1), /same weekday/);
    const core = copy();
    (core.coreLevels as unknown[]).pop();
    rejects(core, /needs 13 entries/);
  });

  it("holds the caps of the database before anything is sent", () => {
    const lines = copy();
    const exercises = at(lines, "sessions.0.sections.1.exercises") as unknown[];
    put(lines, "sessions.0.sections.1.exercises", Array.from({ length: 31 }, () => exercises[0]));
    rejects(lines);
    const sections = copy();
    put(sections, "sessions.0.sections", Array.from({ length: 13 }, () => (at(sections, "sessions.0.sections") as unknown[])[0]));
    rejects(sections);
    const sessions = copy();
    const first = (sessions.sessions as object[])[0]!;
    sessions.sessions = Array.from({ length: 15 }, (_, i) => ({ ...first, weekday: (i % 7) + 1 }));
    rejects(sessions);
  });
});

describe("expandProgramImport", () => {
  const { name, goal, plan } = expandProgramImport(example);

  it("makes one week per week of the table with every session in it", () => {
    expect(name).toBe("Example 13 week block");
    expect(goal).toMatch(/fictional/i);
    expect(plan.weeks.map((week) => week.weekNumber)).toEqual(Array.from({ length: 13 }, (_, i) => i + 1));
    expect(plan.weeks.every((week) => week.workouts.length === 3)).toBe(true);
    expect(plan.phases).toHaveLength(6);
  });

  it("links each week to its phase", () => {
    expect(plan.weeks.map((week) => week.phaseIndex)).toEqual([0, 0, 0, 0, 1, 2, 2, 2, 3, 4, 4, 4, 5]);
  });

  it("reads the numbers of the week as a percent of the one rep max, never as kilograms", () => {
    const squat = (week: number) => plan.weeks[week - 1]!.workouts[0]!.sections[1]!.exercises[0]!;
    expect(squat(1)).toMatchObject({ slug: "back-squat", loadType: "percent_1rm", percent1rm: 70, fixedKg: null, sets: 4, repsMin: 5, repsMax: 5 });
    expect(squat(5).percent1rm).toBe(60);
    expect(squat(5).sets).toBe(3);
    expect(plan.weeks[0]!.workouts[0]!.sections[1]!.exercises[2]).toMatchObject({ loadType: "rpe", targetRpe: 8, percent1rm: null, repsMin: 8, repsMax: 10, perSide: true, loadRule: "per_dumbbell" });
  });

  it("carries measure, per side, load rule and the core level of the week", () => {
    const plank = plan.weeks[0]!.workouts[0]!.sections[2]!.exercises[0]!;
    expect(plank).toMatchObject({ measure: "seconds", perSide: false, loadRule: "total" });
    const carry = plan.weeks[0]!.workouts[1]!.sections[2]!.exercises[0]!;
    expect(carry).toMatchObject({ measure: "meters", loadRule: "combined", loadType: "fixed_kg" });
    expect(plan.weeks.every((week) => week.coreLevel! >= 1 && week.coreLevel! <= 10)).toBe(true);
  });

  it("skips an exercise in a week where its table has null", () => {
    const doc = broken("progressions.row.12", null);
    const last = expandProgramImport(doc).plan.weeks[12]!.workouts[2]!.sections[1]!.exercises;
    expect(last.map((line) => line.slug)).toEqual(["front-squat"]);
  });

  it("throws on an invalid file", () => {
    expect(() => expandProgramImport({ version: 1 })).toThrow();
  });

  it("makes a payload with the new keys, and only when the plan has them", () => {
    const ids = new Map(planSlugs(plan).map((slug) => [slug, `id-${slug}`]));
    const payload = programPlanPayload(plan, ids);
    expect(payload.weeks[0]).toMatchObject({ core_level: 2 });
    expect(payload.weeks[0]!.workouts[0]!.sections[2]!.exercises[0]).toMatchObject({ measure: "seconds", per_side: false, load_rule: "total" });
    const old = programPlanPayload(
      { phases: [], weeks: [{ weekNumber: 1, phaseIndex: 0, notes: null, workouts: [{ weekday: 1, title: "t", kind: "gym", sections: [{ position: 1, label: "l", kind: "strength", durationMinutes: null, exercises: [{ slug: "plank", position: 1, sets: 1, repsMin: 1, repsMax: 1, loadType: "bodyweight", percent1rm: null, fixedKg: null, targetRpe: null, restSeconds: 0 }] }] }] }] },
      new Map([["plank", "p"]]),
    );
    expect(Object.keys(old.weeks[0]!)).not.toContain("core_level");
    expect(Object.keys(old.weeks[0]!.workouts[0]!.sections[0]!.exercises[0]!)).not.toContain("measure");
  });
});

describe("importProgram", () => {
  it("does not call the database with an invalid file", async () => {
    const calls: string[] = [];
    const db = { query: async (sql: string) => (calls.push(sql), { rows: [] }) };
    await expect(importProgram(db, { version: 1 })).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it("stops before creating anything when an exercise is not in the library", async () => {
    const calls: string[] = [];
    const db = {
      query: async (sql: string) => {
        calls.push(sql);
        return { rows: [{ id: "1", slug: "back-squat" }] } as never;
      },
    };
    await expect(importProgram(db, example)).rejects.toThrow(/unknown exercises.*bench-press/);
    expect(calls).toHaveLength(1);
  });
});
