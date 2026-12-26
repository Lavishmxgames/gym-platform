import { describe, expect, it } from "vitest";
import { buildProgramPlan, planSlugs, prescribedLoadInUnit, prescribedLoadKg, programInputSchema, programPlanPayload } from "./program";

describe("program input", () => {
  it("trims the name and turns an empty goal into null", () => {
    const parsed = programInputSchema.parse({ name: "  Base block  ", goal: "   ", template: "full_body_3" });
    expect(parsed).toEqual({ name: "Base block", goal: null, template: "full_body_3" });
  });

  it("rejects an empty or very long name, a long goal and an unknown template", () => {
    expect(programInputSchema.safeParse({ name: "  ", template: "blank" }).success).toBe(false);
    expect(programInputSchema.safeParse({ name: "x".repeat(121), template: "blank" }).success).toBe(false);
    expect(programInputSchema.safeParse({ name: "ok", goal: "g".repeat(501), template: "blank" }).success).toBe(false);
    expect(programInputSchema.safeParse({ name: "ok", template: "other" }).success).toBe(false);
  });
});

describe("program input text safety", () => {
  it.each(["a\u0000b", "a\u0007b", "a\u0085b", "a\udc00b"])("refuses control characters and lone surrogates in the name and the goal (%#)", (text) => {
    expect(programInputSchema.safeParse({ name: text, template: "blank" }).success).toBe(false);
    expect(programInputSchema.safeParse({ name: "ok", goal: text, template: "blank" }).success).toBe(false);
  });
  it("keeps joiners in the name: a family emoji and a Persian text", () => {
    for (const name of ["👨\u200d👩\u200d👧\u200d👦", "می\u200cخواهم"]) expect(programInputSchema.parse({ name, template: "blank" }).name).toBe(name);
  });
  it("keeps quotes, SQL looking text, Unicode and line breaks of the goal", () => {
    const goal = "Get 'strong'; -- /* */ 😀\nline 2";
    expect(programInputSchema.parse({ name: "O'Brien \"x\" Ñ", goal, template: "blank" })).toEqual({ name: "O'Brien \"x\" Ñ", goal, template: "blank" });
  });
});

describe("full body template", () => {
  const plan = buildProgramPlan("full_body_3", "en");

  it("has four weeks with three sessions each, the last one a deload", () => {
    expect(plan.weeks.map((week) => week.weekNumber)).toEqual([1, 2, 3, 4]);
    expect(plan.weeks.every((week) => week.workouts.length === 3)).toBe(true);
    expect(plan.phases).toEqual([
      { name: "Strength", kind: "strength", firstWeek: 1, lastWeek: 3 },
      { name: "Deload", kind: "deload", firstWeek: 4, lastWeek: 4 },
    ]);
    expect(plan.weeks[3]?.phaseIndex).toBe(1);
  });

  it("raises the percent for three weeks and drops it in the deload", () => {
    const squat = plan.weeks.map((week) => week.workouts[0]?.sections[1]?.exercises[0]?.percent1rm);
    expect(squat).toEqual([70, 75, 80, 60]);
  });

  it("keeps positions and weekdays valid and unique", () => {
    for (const week of plan.weeks) {
      expect(week.workouts.map((workout) => workout.weekday)).toEqual([1, 3, 5]);
      for (const workout of week.workouts) {
        expect(workout.sections.map((section) => section.position)).toEqual([1, 2, 3]);
        for (const section of workout.sections) {
          expect(section.exercises.map((line) => line.position)).toEqual(section.exercises.map((_, i) => i + 1));
        }
      }
    }
  });

  it("only prescribes percent where it makes sense and effort where it does not", () => {
    for (const week of plan.weeks) {
      for (const workout of week.workouts) {
        for (const section of workout.sections) {
          for (const line of section.exercises) {
            expect(line.repsMin ?? 0).toBeLessThanOrEqual(line.repsMax ?? 0);
            if (line.loadType === "percent_1rm") expect(line.percent1rm).toBeGreaterThan(0);
            if (line.loadType === "rpe") expect(line.targetRpe).toBeGreaterThanOrEqual(1);
            if (line.loadType === "bodyweight") expect(line.percent1rm).toBeNull();
          }
        }
      }
    }
  });

  it("lists each exercise once and speaks the language asked for", () => {
    const slugs = planSlugs(plan);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs).toContain("back-squat");
    expect(buildProgramPlan("full_body_3", "es").phases[0]?.name).toBe("Fuerza");
  });

  it("is empty for a blank program", () => {
    expect(buildProgramPlan("blank", "es")).toEqual({ phases: [], weeks: [] });
  });
});

describe("prescribed load", () => {
  const percent = { load_type: "percent_1rm", percent_1rm: 75, fixed_kg: null } as const;

  it("follows the one rep max and rounds to the plates of the unit", () => {
    expect(prescribedLoadKg(percent, 150, "kg")).toBe(112.5);
    // 75% of 150 kg is 247.8 lb, the closest 5 lb step is 250 lb
    expect(prescribedLoadInUnit(percent, 150, "lb")).toBe(250);
  });

  it("is unknown without a one rep max", () => {
    expect(prescribedLoadKg(percent, null, "kg")).toBeNull();
    expect(prescribedLoadKg(percent, 0, "kg")).toBeNull();
  });

  it("uses the fixed weight as is and has none for effort or bodyweight", () => {
    expect(prescribedLoadKg({ load_type: "fixed_kg", percent_1rm: null, fixed_kg: 60 }, null, "kg")).toBe(60);
    expect(prescribedLoadKg({ load_type: "rpe", percent_1rm: null, fixed_kg: null }, 100, "kg")).toBeNull();
    expect(prescribedLoadKg({ load_type: "bodyweight", percent_1rm: null, fixed_kg: null }, 100, "kg")).toBeNull();
  });
});

describe("plan payload", () => {
  const plan = buildProgramPlan("full_body_3", "en");
  const ids = new Map(planSlugs(plan).map((slug, index) => [slug, `id-${index}`]));

  it("carries the library id of every line and no owner or origin", () => {
    const payload = programPlanPayload(plan, ids);
    expect(payload.weeks).toHaveLength(4);
    const lines = payload.weeks.flatMap((week) => week.workouts.flatMap((w) => w.sections.flatMap((s) => s.exercises)));
    expect(lines.every((line) => (line.exercise_id ?? "").startsWith("id-"))).toBe(true);
    expect(JSON.stringify(payload)).not.toMatch(/user_id|origin|created_by/);
  });

  it("points each week to its phase, and to none in a blank program", () => {
    expect(programPlanPayload(plan, ids).weeks.map((week) => week.phase_index)).toEqual([0, 0, 0, 1]);
    expect(programPlanPayload(buildProgramPlan("blank", "en"), ids)).toEqual({ phases: [], weeks: [] });
  });

  it("refuses a plan with an exercise that is not in the library", () => {
    const missing = new Map([...ids].slice(1));
    expect(() => programPlanPayload(plan, missing)).toThrow(/missing exercise/);
  });
});

describe("percent that cannot become a load", () => {
  it("is shown without a weight instead of failing", () => {
    for (const percent_1rm of [0, 500, -5]) {
      expect(prescribedLoadKg({ load_type: "percent_1rm", percent_1rm, fixed_kg: null }, 100, "kg")).toBeNull();
    }
  });
});
