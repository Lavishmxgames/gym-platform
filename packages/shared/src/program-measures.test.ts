import { describe, expect, it } from "vitest";
import { buildProgramPlan, planSlugs, plannedExerciseSchema, programPlanPayload, programPlanSchema, programTemplateIds } from "./program";

describe("every template passes the plan schema", () => {
  for (const id of programTemplateIds) {
    for (const locale of ["es", "en"] as const) {
      it(`${id} in ${locale}`, () => {
        expect(() => programPlanSchema.parse(buildProgramPlan(id, locale))).not.toThrow();
      });
    }
  }
});

// Measures (reps, seconds, meters), per side, load rules and core level through the plan (issue 74).

describe("conditioning template with measures", () => {
  const plan = buildProgramPlan("conditioning_2", "en");
  const lines = plan.weeks.flatMap((week) => week.workouts.flatMap((w) => w.sections.flatMap((s) => s.exercises)));

  it("carries seconds, meters, per side and a load rule", () => {
    expect(lines.find((l) => l.slug === "plank")).toMatchObject({ measure: "seconds", repsMin: 30, repsMax: 45 });
    expect(lines.find((l) => l.slug === "sprint-30m")).toMatchObject({ measure: "meters", sets: 4, repsMin: 30, loadType: "rpe", targetRpe: 7 });
    expect(lines.find((l) => l.slug === "farmer-walk")).toMatchObject({ measure: "meters", loadRule: "total", perSide: false });
    expect(lines.find((l) => l.slug === "bulgarian-split-squat")).toMatchObject({ measure: "reps", perSide: true, loadRule: "per_dumbbell" });
  });

  it("prescribes no weight and no percent, only effort or body weight", () => {
    for (const line of lines) {
      expect(line.percent1rm).toBeNull();
      expect(line.fixedKg).toBeNull();
      expect(["rpe", "bodyweight"]).toContain(line.loadType);
    }
  });

  it("has a core level per week and speaks both languages", () => {
    expect(plan.weeks.map((week) => week.coreLevel)).toEqual([1, 2]);
    expect(buildProgramPlan("conditioning_2", "es").weeks[0]?.workouts[0]?.title).toBe("Sesión A: pierna, core y velocidad");
  });

  it("sends measure, per_side, load_rule and core_level in the payload", () => {
    const ids = new Map(planSlugs(plan).map((slug, index) => [slug, `id-${index}`]));
    const payload = programPlanPayload(plan, ids);
    const exercises = payload.weeks.flatMap((week) => week.workouts.flatMap((w) => w.sections.flatMap((s) => s.exercises)));
    expect(payload.weeks.map((week) => (week as { core_level?: number }).core_level)).toEqual([1, 2]);
    expect(exercises.find((e) => e.exercise_id === ids.get("farmer-walk"))).toMatchObject({ measure: "meters", per_side: false, load_rule: "total" });
  });
});

describe("plan validation with the ceilings of the database", () => {
  const line = (over: Record<string, unknown>) => ({
    slug: "plank",
    position: 1,
    sets: 3,
    repsMin: 60,
    repsMax: 60,
    loadType: "bodyweight",
    percent1rm: null,
    fixedKg: null,
    targetRpe: null,
    restSeconds: 60,
    ...over,
  });
  const ok = (over: Record<string, unknown>) => plannedExerciseSchema.safeParse(line(over)).success;

  it("accepts 60 seconds and 40 meters and refuses the same numbers over their ceiling", () => {
    expect(ok({ measure: "seconds", repsMin: 60, repsMax: 60 })).toBe(true);
    expect(ok({ measure: "seconds", repsMin: 28800, repsMax: 28800 })).toBe(true);
    expect(ok({ measure: "seconds", repsMax: 28801 })).toBe(false);
    expect(ok({ measure: "meters", repsMin: 30000, repsMax: 30000 })).toBe(true);
    expect(ok({ measure: "meters", repsMax: 30001 })).toBe(false);
    expect(ok({ measure: "reps", repsMin: 200, repsMax: 200 })).toBe(true);
    expect(ok({ measure: "reps", repsMax: 201 })).toBe(false);
    // Without a measure the line counts reps, so 60 is fine and 300 is not
    expect(ok({ repsMax: 60 })).toBe(true);
    expect(ok({ repsMin: 300, repsMax: 300 })).toBe(false);
  });

  it("refuses a minimum above the maximum, an unknown measure or rule and a non boolean side", () => {
    expect(ok({ repsMin: 10, repsMax: 5 })).toBe(false);
    expect(ok({ measure: "minutes" })).toBe(false);
    expect(ok({ loadRule: "heavy" })).toBe(false);
    expect(ok({ perSide: "yes" })).toBe(false);
  });

  it("refuses NaN, Infinity and the edges just outside every range", () => {
    expect(ok({ repsMax: Number.NaN })).toBe(false);
    expect(ok({ repsMax: Number.POSITIVE_INFINITY })).toBe(false);
    expect(ok({ sets: 0 })).toBe(false);
    expect(ok({ sets: 101 })).toBe(false);
    expect(ok({ sets: 100 })).toBe(true);
    expect(ok({ loadType: "rpe", targetRpe: 0 })).toBe(false);
    expect(ok({ loadType: "rpe", targetRpe: 11 })).toBe(false);
    expect(ok({ loadType: "rpe", targetRpe: 10 })).toBe(true);
    expect(ok({ restSeconds: -1 })).toBe(false);
    expect(ok({ restSeconds: 7201 })).toBe(false);
    expect(ok({ restSeconds: 7200 })).toBe(true);
    expect(ok({ loadType: "percent_1rm", percent1rm: 0 })).toBe(false);
    expect(ok({ loadType: "percent_1rm", percent1rm: 120 })).toBe(true);
    expect(ok({ loadType: "percent_1rm", percent1rm: 120.5 })).toBe(false);
  });

  it("refuses a core level of 0 or 11 and accepts 1, 10 and none", () => {
    const week = (coreLevel: number | null | undefined) => ({
      phases: [],
      weeks: [{ weekNumber: 1, phaseIndex: 0, notes: null, coreLevel, workouts: [] }],
    });
    expect(programPlanSchema.safeParse(week(0)).success).toBe(false);
    expect(programPlanSchema.safeParse(week(11)).success).toBe(false);
    expect(programPlanSchema.safeParse(week(1)).success).toBe(true);
    expect(programPlanSchema.safeParse(week(10)).success).toBe(true);
    expect(programPlanSchema.safeParse(week(null)).success).toBe(true);
    expect(programPlanSchema.safeParse(week(undefined)).success).toBe(true);
  });

  it("checks that a phase does not end before it starts and that a week points to a real phase", () => {
    const phase = (firstWeek: number, lastWeek: number) => ({ name: "P", kind: "custom" as const, firstWeek, lastWeek });
    const week = (phaseIndex: number) => ({ weekNumber: 1, phaseIndex, notes: null, workouts: [] });
    expect(programPlanSchema.safeParse({ phases: [phase(3, 2)], weeks: [] }).success).toBe(false);
    expect(programPlanSchema.safeParse({ phases: [phase(2, 2)], weeks: [week(0)] }).success).toBe(true);
    expect(programPlanSchema.safeParse({ phases: [phase(1, 1)], weeks: [week(1)] }).success).toBe(false);
    // Without phases the payload sends no phase index, so the index is not checked
    expect(programPlanSchema.safeParse({ phases: [], weeks: [week(0)] }).success).toBe(true);
  });

  it("builds the payload from the parsed data, so unknown keys never reach the database", () => {
    const plan = buildProgramPlan("conditioning_2", "en");
    const ids = new Map(planSlugs(plan).map((slug, index) => [slug, `id-${index}`]));
    const dirty = structuredClone(plan) as unknown as { weeks: { forged?: string; workouts: { owner?: string }[] }[] };
    dirty.weeks[0]!.forged = "x";
    dirty.weeks[0]!.workouts[0]!.owner = "someone";
    const payload = programPlanPayload(dirty as unknown as typeof plan, ids);
    expect(JSON.stringify(payload)).not.toMatch(/forged|owner|someone/);
  });

  it("stops programPlanPayload when a line or the core level is out of range", () => {
    const plan = buildProgramPlan("conditioning_2", "en");
    const ids = new Map(planSlugs(plan).map((slug, index) => [slug, `id-${index}`]));
    const bad = structuredClone(plan);
    bad.weeks[0]!.workouts[0]!.sections[1]!.exercises[0]!.repsMax = 30001;
    expect(() => programPlanPayload(bad, ids)).toThrow(/invalid plan at weeks\.0\.workouts\.0\.sections\.1\.exercises\.0\.repsMax/);
    const badCore = structuredClone(plan);
    badCore.weeks[0]!.coreLevel = 11;
    expect(() => programPlanPayload(badCore, ids)).toThrow(/invalid plan/);
  });
});
