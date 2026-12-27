import { beforeEach, describe, expect, it, vi } from "vitest";

// The workout screen shows what was prescribed next to what was performed. The prescription is read from the
// program of the person, the performed sets from the log, and the two are never mixed in the rows.

type Call = { method: string; args: unknown[] };

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  redirect: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  results: new Map<string, { data?: unknown; error?: unknown }[]>(),
  recorded: [] as { table: string; calls: { method: string; args: unknown[] }[] }[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    from: (table: string) => {
      const calls: Call[] = [];
      mocks.recorded.push({ table, calls });
      const result = mocks.results.get(table)?.shift() ?? { data: [] };
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "is", "lte", "gt", "in", "not", "order", "limit", "maybeSingle"]) {
        builder[method] = (...args: unknown[]) => {
          calls.push({ method, args });
          return builder;
        };
      }
      builder.then = (resolve: (value: unknown) => unknown) => resolve({ error: null, ...result });
      return builder;
    },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, Link: "a" }));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("next-intl/server", () => ({
  // Keys with their values, so the test can read what the page would say
  getTranslations: async () => (key: string, values?: Record<string, unknown>) => (values ? `${key}${JSON.stringify(values)}` : key),
}));
vi.mock("@/components/set-form", () => ({ SetForm: () => null }));
vi.mock("@/app/actions/workouts", () => ({ deleteSetAction: () => undefined, finishWorkoutAction: () => undefined, discardWorkoutAction: () => undefined, startWorkoutAction: () => undefined }));

import WorkoutPage from "./[id]/page";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const user = id(1);
const log = id(2);
const workout = id(3);
const section = id(4);
const squatLine = id(5);
const plankLine = id(6);
const squat = id(7);
const plank = id(8);

const eqCalls = (table: string) =>
  mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls.filter((call) => call.method === "eq").map((call) => call.args));

const line = (overrides: Record<string, unknown>) => ({
  position: 1,
  sets: 4,
  reps_min: 5,
  reps_max: 5,
  measure: "reps",
  per_side: false,
  load_rule: "total",
  load_type: "percent_1rm",
  percent_1rm: 75,
  fixed_kg: null,
  target_rpe: null,
  rest_seconds: null,
  tempo: null,
  notes: null,
  ...overrides,
});

const plan = {
  id: workout,
  weekday: 1,
  title: "Lower",
  kind: "gym",
  workout_sections: [
    {
      id: section,
      position: 1,
      label: "Main",
      kind: "strength",
      duration_minutes: null,
      workout_exercises: [
        line({ id: squatLine, exercise_id: squat }),
        line({ id: plankLine, exercise_id: plank, position: 2, sets: 2, reps_min: 30, reps_max: 60, measure: "seconds", per_side: true, load_type: "bodyweight", percent_1rm: null }),
      ],
    },
  ],
};

const set = (n: number, overrides: Record<string, unknown>) => ({
  id: id(100 + n),
  exercise_id: squat,
  workout_exercise_id: squatLine,
  // The copy of the line id follows the link unless a test says the line is gone
  planned_line_id: "workout_exercise_id" in overrides ? overrides.workout_exercise_id : squatLine,
  measure: "reps",
  set_number: n,
  reps: 5,
  load_kg: 112.5,
  bar_kg: 20,
  entered_value: 112.5,
  entered_unit: "kg",
  rpe: null,
  ...overrides,
});

const exercise = (exerciseId: string, slug: string) => ({
  id: exerciseId,
  slug,
  category: "strength",
  default_bar_id: null,
  exercise_translations: [{ locale: "en", name: slug }],
});

function arrange(options: { workoutId?: string | null; sets?: unknown[]; planResult?: { data?: unknown; error?: unknown }; endedAt?: string | null } = {}) {
  const workoutId = options.workoutId === undefined ? workout : options.workoutId;
  mocks.results.set("workout_logs", [{ data: { id: log, workout_id: workoutId, performed_on: "2026-11-04", started_at: "2026-11-04T10:00:00Z", ended_at: options.endedAt ?? null } }]);
  mocks.results.set("set_logs", [{ data: options.sets ?? [] }]);
  mocks.results.set("exercises", [{ data: [exercise(squat, "back-squat"), exercise(plank, "plank")] }]);
  mocks.results.set("bars", [{ data: [] }]);
  mocks.results.set("profiles", [{ data: { display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: "UTC" } }]);
  mocks.results.set("workouts", [options.planResult ?? { data: plan }]);
  mocks.results.set("one_rep_maxes", [
    { data: [{ id: id(50), exercise_id: squat, value_kg: 150, entered_value: 150, entered_unit: "kg", bar_id: null, measured_on: "2026-11-01", source: "test", created_at: "2026-11-01T10:00:00Z" }] },
  ]);
}

const render = async () => JSON.stringify(await WorkoutPage({ params: Promise.resolve({ locale: "es", id: log }), searchParams: Promise.resolve({}) }));

beforeEach(() => {
  mocks.recorded.length = 0;
  mocks.results.clear();
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } } });
  mocks.redirect.mockReset();
  mocks.notFound.mockClear();
});

describe("workout page with a planned session", () => {
  it("asks for the log with the own id, then for the session it points to and the own maxes", async () => {
    arrange();
    await render();
    expect(eqCalls("workout_logs")).toEqual(expect.arrayContaining([["id", log], ["user_id", user]]));
    expect(eqCalls("workouts")).toContainEqual(["id", workout]);
    expect(eqCalls("one_rep_maxes")).toContainEqual(["user_id", user]);
  });

  it("shows the prescription and the load rounded to plates in the unit of the person", async () => {
    arrange();
    const html = await render();
    expect(html).toContain("plannedSession");
    expect(html).toContain("Lower");
    // 75% of 150 kg is 112.5 kg
    expect(html).toContain('percentLoad{\\"percent\\":75,\\"weight\\":\\"112.5 kg\\"}');
    expect(html).toContain("setsReps");
  });

  it("compares performed against prescribed: sets done, reps and load", async () => {
    arrange({ sets: [set(1, {}), set(2, { reps: 4, load_kg: 110, entered_value: 110 })] });
    const html = await render();
    expect(html).toContain('progress{\\"done\\":2,\\"total\\":4}');
    expect(html).toContain("standing.within");
    expect(html).toContain("standing.below");
  });

  it("counts a set only under the line it is linked to, the rest are free sets", async () => {
    arrange({ sets: [set(1, {}), set(1, { id: id(120), workout_exercise_id: null, exercise_id: plank })] });
    const html = await render();
    expect(html).toContain('progress{\\"done\\":1,\\"total\\":4}');
    // the free set keeps the way a free workout lists it, under its exercise
    expect(html).toContain("plank");
  });

  it("shows seconds, each side and a bodyweight set without load", async () => {
    arrange({ sets: [set(1, { exercise_id: plank, workout_exercise_id: plankLine, measure: "seconds", reps: 45, load_kg: null, bar_kg: null, entered_value: null, entered_unit: null })] });
    const html = await render();
    expect(html).toContain('measureValue.seconds');
    expect(html).toContain("30-60");
    expect(html).toContain("perSide");
    expect(html).toContain("bodyweight");
  });

  it("words no bodyweight on a line or a set with no weight on an externally loaded exercise, and keeps the weight optional (issue 315)", async () => {
    arrange({ sets: [set(1, { load_kg: null, bar_kg: null, entered_value: null, entered_unit: null, load_rule: "total" })] });
    const bare = line({ id: squatLine, exercise_id: squat, load_type: "bodyweight", percent_1rm: null });
    mocks.results.set("workouts", [{ data: { ...plan, workout_sections: [{ ...plan.workout_sections[0], workout_exercises: [bare] }] } }]);
    mocks.results.set("exercises", [{ data: [{ ...exercise(squat, "leg-press"), equipment: "machine" }] }]);
    const html = await render();
    expect(html).not.toContain("bodyweight");
    expect(html).toContain('repsOnly{\\"value\\":5}');
    expect(html).toContain('"weightOptional":true');
    expect(JSON.stringify(mocks.recorded)).toContain("equipment, default_load_rule");
  });

  it("treats a program that was removed as a free workout", async () => {
    arrange({ workoutId: null });
    const html = await render();
    expect(mocks.recorded.map((entry) => entry.table)).not.toContain("workouts");
    expect(html).not.toContain("plannedSession");
  });

  it("falls back to a free workout when the session is not visible", async () => {
    arrange({ planResult: { data: null } });
    const html = await render();
    expect(html).not.toContain("plannedSession");
  });

  it("fails loudly when the session cannot be read, instead of showing an empty plan", async () => {
    arrange({ planResult: { error: { code: "57P01" } } });
    await expect(render()).rejects.toThrow(/unavailable/);
  });

  it("answers 404 for the workout of someone else", async () => {
    arrange();
    mocks.results.set("workout_logs", [{ data: null }]);
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.recorded.map((entry) => entry.table)).not.toContain("workouts");
  });
});

describe("workout page details", () => {
  const withLines = (lines: Record<string, unknown>[]) => ({
    ...plan,
    workout_sections: [{ ...plan.workout_sections[0]!, workout_exercises: lines }],
  });
  const setProps = (html: string) => (JSON.parse(`[${html.match(/"line":(\{[^}]*\})/g)?.map((m) => m.slice(7)).join(",") ?? ""}]`) as Record<string, unknown>[]);

  it("preloads the same rounded number the prescription shows: 62.6 kg stays 62.6 and counts as met after 62.5", async () => {
    arrange({
      planResult: { data: withLines([line({ id: squatLine, exercise_id: squat, load_type: "fixed_kg", percent_1rm: null, fixed_kg: 62.6 })]) },
      sets: [set(1, { load_kg: 62.5, entered_value: 62.5 })],
    });
    const html = await render();
    expect(setProps(html)[0]).toMatchObject({ suggestedWeight: 62.6 });
    expect(html).toContain("standing.within");
    expect(html).not.toContain("standing.below");
    expect(html).not.toContain("standing.above");
  });

  it("preloads pounds without a plate rounding that drifts: 60 kg is 132.28 lb and 132.5 lb counts as met", async () => {
    arrange({
      planResult: { data: withLines([line({ id: squatLine, exercise_id: squat, load_type: "fixed_kg", percent_1rm: null, fixed_kg: 60 })]) },
      sets: [set(1, { load_kg: 60.102, entered_value: 132.5, entered_unit: "lb" })],
    });
    mocks.results.set("profiles", [{ data: { display_name: null, locale: "es", weight_unit: "lb", distance_unit: "km", timezone: "UTC" } }]);
    const html = await render();
    expect(setProps(html)[0]).toMatchObject({ suggestedWeight: 132.28 });
    expect(html).not.toContain("standing.below");
    expect(html).not.toContain("standing.above");
  });

  it("still shows below when a whole plate step is missing", async () => {
    arrange({
      planResult: { data: withLines([line({ id: squatLine, exercise_id: squat, load_type: "fixed_kg", percent_1rm: null, fixed_kg: 100 })]) },
      sets: [set(1, { load_kg: 95, entered_value: 95 })],
    });
    expect(await render()).toContain("loadStanding{\\\"standing\\\":\\\"standing.below\\\"}");
  });

  it("allows an empty weight on a line added to the body weight", async () => {
    arrange({ planResult: { data: withLines([line({ id: plankLine, exercise_id: plank, load_type: "fixed_kg", percent_1rm: null, fixed_kg: 10, load_rule: "added_to_bodyweight" })]) } });
    expect(setProps(await render())[0]).toMatchObject({ weightOptional: true });
  });

  it("does not turn a plan that fails the schema into a free workout", async () => {
    arrange({ planResult: { data: { id: workout, title: "Lower" } } });
    await expect(render()).rejects.toThrow(/plan unavailable/);
  });

  it("lists a free set in seconds or bodyweight the way a planned one is listed", async () => {
    arrange({
      workoutId: null,
      sets: [set(1, { workout_exercise_id: null, exercise_id: plank, measure: "seconds", reps: 45, load_kg: null, bar_kg: null, entered_value: null, entered_unit: null })],
    });
    const html = await render();
    expect(html).toContain("measureValue.seconds");
    expect(html).toContain("bodyweight");
  });

  it("gives the free set form the default measure of each exercise, and reads only that column for it (ADR 0028)", async () => {
    arrange({ workoutId: null });
    mocks.results.set("exercises", [{ data: [{ ...exercise(plank, "plank"), default_measure: "seconds" }, exercise(squat, "back-squat")] }]);
    const html = await render();
    expect(html).toContain('"defaultMeasure":"seconds"');
    expect(html).toContain('"defaultMeasure":null');
    expect(JSON.stringify(mocks.recorded)).toContain("default_measure");
  });

  it("names the exercise and the number of the set in every delete control, and asks before removing it", async () => {
    arrange({ sets: [set(1, {}), set(2, { workout_exercise_id: null, exercise_id: plank })] });
    const html = await render();
    expect(html).toContain('deleteSetNamed{\\"number\\":1,\\"name\\":\\"back-squat\\"}');
    expect(html).toContain('deleteSetNamed{\\"number\\":2,\\"name\\":\\"plank\\"}');
    // Every delete control is the confirmation, never a bare submit button for the action
    expect(html.match(/"look":"text"/g)).toHaveLength(2);
    expect(html.match(/deleteSetQuestion\{/g)).toHaveLength(2);
    expect(html).not.toMatch(/"aria-label":"deleteSetNamed/);
  });

  it("puts the same finish control at the top and at the bottom, with the counts of this workout, notes left out (issue 327)", async () => {
    const note = line({ id: id(9), exercise_id: plank, position: 3, sets: null, reps_min: null, reps_max: null, load_type: "bodyweight", percent_1rm: null, prescription_text: "Easy bike" });
    arrange({ planResult: { data: withLines([line({ id: squatLine, exercise_id: squat }), line({ id: plankLine, exercise_id: plank, position: 2 }), note]) }, sets: [set(1, {}), set(2, {})] });
    const html = await render();
    const controls = html.match(/"logId":"[^"]+","summary":\{[^}]*\}?\},"tone":"light"/g) ?? [];
    expect(controls).toHaveLength(2);
    expect(controls[0]).toBe(controls[1]);
    expect(controls[0]).toContain(`"logId":"${log}","summary":{"sets":2,"exercises":1,"planned":{"lines":2,"pending":1}}`);
    expect(html).toContain('openStatus{\\"count\\":2}');
  });

  it("gives a free workout with no sets a summary with nothing planned", async () => {
    arrange({ workoutId: null });
    expect(await render()).toContain('"summary":{"sets":0,"exercises":0,"planned":null}');
  });

  it("offers no finish control when the sets cannot be read, so none can say there are no sets", async () => {
    arrange();
    mocks.results.set("set_logs", [{ error: { code: "57P01" } }]);
    await expect(render()).rejects.toThrow(/unavailable/);
  });

  it("stops when the sets reach the cap of the API, so a cut read never invites to log a set again", async () => {
    arrange({ sets: Array.from({ length: 1000 }, (_, n) => set(n + 1, { id: id(5000 + n) })) });
    await expect(render()).rejects.toThrow(/unavailable/);
  });

  it("does not point aria-labelledby to a heading that is not there", async () => {
    arrange({ workoutId: null });
    const html = await render();
    expect(html).not.toContain("aria-labelledby");
    arrange();
    const planned = await render();
    expect(planned).toContain('"aria-labelledby":"free-title"');
    expect(planned).toContain('"id":"free-title"');
  });
});

// A finished workout is compared with the prescription saved when it ended (issue 78), not with the program now

const snapshotRow = (overrides: Record<string, unknown> = {}) => ({
  workout_exercise_id: squatLine,
  exercise_id: squat,
  line_order: 1,
  sets: 5,
  reps_min: 5,
  reps_max: 5,
  measure: "reps",
  per_side: false,
  load_rule: "total",
  load_type: "percent_1rm",
  percent_1rm: "80.00",
  fixed_kg: null,
  target_rpe: null,
  one_rep_max_kg: "115.000",
  prescribed_load_kg: "92.500",
  ...overrides,
});

const tablesRead = () => mocks.recorded.map((entry) => entry.table);

describe("workout page of an open workout", () => {
  it("offers the discard control with the number of sets", async () => {
    arrange({ sets: [set(1, {}), set(2, {})] });
    expect(await render()).toContain(`"logId":"${log}","sets":2,"tone":"light"`);
    arrange();
    expect(await render()).toContain(`"logId":"${log}","sets":0`);
  });

  it("never reads the snapshot table, it compares with the program as it is now", async () => {
    arrange();
    mocks.results.set("workout_log_prescriptions", [{ data: [snapshotRow()] }]);
    const html = await render();
    expect(tablesRead()).not.toContain("workout_log_prescriptions");
    expect(html).not.toContain("savedSession");
    expect(html).not.toContain("legacyNote");
    expect(html).toContain('percentLoad{\\"percent\\":75,\\"weight\\":\\"112.5 kg\\"}');
  });
});

describe("workout page of an open workout, reads", () => {
  it("never reads the count of lines of the session, that is for the finished detail", async () => {
    arrange();
    await render();
    expect(tablesRead()).not.toContain("workout_sections");
  });
});

describe("workout page with an imported line (issue 140)", () => {
  const imported = {
    ...plan,
    workout_sections: [
      {
        ...plan.workout_sections[0]!,
        workout_exercises: [
          line({ id: squatLine, exercise_id: squat, sets: null, reps_min: null, reps_max: null, load_type: "bodyweight", percent_1rm: null, prescription_text: "10 min easy bike", unit_text: "zone 2" }),
          line({ id: plankLine, exercise_id: plank, position: 2, prescription_text: "heavy single at the end", equipment: "Hex bar", bar_kg: 27.5, notes: "Neutral back" }),
        ],
      },
    ],
  };

  it("asks for the free text columns", async () => {
    arrange({ planResult: { data: imported } });
    await render();
    const selects = mocks.recorded.filter((entry) => entry.table === "workouts").flatMap((entry) => entry.calls.filter((call) => call.method === "select").map((call) => String(call.args[0])));
    for (const column of ["prescription_text", "unit_text", "equipment", "bar_kg"]) expect(selects.join(" ")).toContain(column);
  });

  it("shows the text, the unit, both with sets, the equipment and the cue; never no prescription", async () => {
    arrange({ planResult: { data: imported } });
    const html = await render();
    expect(html).toContain("10 min easy bike · zone 2");
    expect(html).toContain("heavy single at the end");
    expect(html).toContain("setsReps");
    expect(html).toContain("Hex bar");
    expect(html).toContain("barWeight");
    expect(html).toContain("Neutral back");
    expect(html).not.toContain("noPrescription");
  });
});

describe("an open log of another day (issue 325)", () => {
  const page = async (search: { error?: string; notice?: string } = {}) => JSON.stringify(await WorkoutPage({ params: Promise.resolve({ locale: "en", id: log }), searchParams: Promise.resolve(search) }));

  it("says that the open log was resumed, with its date, only when the start asked for another one", async () => {
    arrange();
    expect(await page({ notice: "resumed_other_day" })).toMatch(/resumedOtherDay\{[^}]*November 4, 2026/);
    arrange();
    expect(await page({ notice: "anything" })).not.toContain("resumedOtherDay");
    arrange();
    expect(await page()).not.toContain("resumedOtherDay");
  });

  it("gives the finish control the day of a log dated before the day it was opened, and none otherwise", async () => {
    arrange();
    expect(await page()).toContain('"pastDay":null');
    arrange();
    mocks.results.set("workout_logs", [{ data: { id: log, workout_id: workout, performed_on: "2026-11-02", started_at: "2026-11-04T10:00:00Z", ended_at: null } }]);
    expect(await page()).toContain('"pastDay":"Monday, November 2, 2026"');
  });
});

describe("workout page and the last logged weight (issue 313)", () => {
  type Option = { suggestedWeight: number | null; barId: string; lastWeight?: { status: string; weight?: number; barIncluded?: boolean; day?: string } };
  const bar = id(60);
  const goblet = line({ id: squatLine, exercise_id: squat, load_type: "bodyweight", percent_1rm: null });
  const lastRow = (overrides: Record<string, unknown> = {}) => ({
    load_kg: "24.000",
    bar_id: null,
    bar_kg: null,
    entered_value: "24",
    entered_unit: "kg",
    workout_logs: { performed_on: "2026-11-01" },
    ...overrides,
  });
  const womenBar = { id: bar, name: "Women olympic bar", weight_kg: "15" };
  /** The first read of `set_logs` is the sets of the open workout, the next one is the last weight of the one line */
  function arrangeLast(planned: Record<string, unknown>, last: { data?: unknown; error?: unknown }, library: Record<string, unknown> = { equipment: "kettlebell" }) {
    arrange({ planResult: { data: { ...plan, workout_sections: [{ ...plan.workout_sections[0]!, workout_exercises: [planned] }] } } });
    mocks.results.set("exercises", [{ data: [{ ...exercise(squat, "goblet-squat"), ...library }] }]);
    mocks.results.set("set_logs", [{ data: [] }, last]);
  }
  const option = async () => {
    const match = (await render()).match(/"line":(\{(?:[^{}]|\{[^{}]*\})*\})/);
    return JSON.parse(match![1]!) as Option;
  };

  it("asks for the own sets of the same exercise, measure and load rule", async () => {
    arrangeLast(goblet, { data: [lastRow()] });
    await render();
    expect(eqCalls("set_logs")).toEqual(
      expect.arrayContaining([
        ["workout_logs.user_id", user],
        ["exercise_id", squat],
        ["measure", "reps"],
        ["load_rule", "total"],
        ["completed", true],
      ]),
    );
  });

  it("asks for the last weight and the maxes up to the day of the log, so a past session reads what was known then (issue 325)", async () => {
    arrangeLast(line({ id: squatLine, exercise_id: squat }), { data: [lastRow()] });
    await render();
    const lte = (table: string) => mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls.filter((call) => call.method === "lte").map((call) => call.args));
    expect(lte("set_logs")).toEqual([["workout_logs.performed_on", "2026-11-04"]]);
    expect(lte("one_rep_maxes")).toEqual([["measured_on", "2026-11-04"]]);
  });

  it("gives a line with no prescribed weight the last one, with its day", async () => {
    arrangeLast(goblet, { data: [lastRow()] });
    const result = await option();
    expect(result.suggestedWeight).toBeNull();
    expect(result.lastWeight).toMatchObject({ status: "found", weight: 24, barIncluded: false, prefill: true });
    expect(result.lastWeight!.day).toContain("2026");
  });

  it("sends the last weight in both units, each read from the stored load (issue 344)", async () => {
    arrangeLast(goblet, { data: [lastRow({ load_kg: "20.412", entered_value: "45", entered_unit: "lb" })] });
    expect((await option()).lastWeight).toMatchObject({ weight: 20.5, otherUnitWeight: 45 });
  });

  for (const equipment of ["bike", "jump_rope"]) {
    it(`words neither a weight nor bodyweight on a ${equipment} line and its set (issues 338 and 344)`, async () => {
      arrange({ planResult: { data: { ...plan, workout_sections: [{ ...plan.workout_sections[0]!, workout_exercises: [{ ...goblet, measure: "seconds" }] }] } }, sets: [set(1, { measure: "seconds", reps: 45, load_kg: null, bar_kg: null, entered_value: null, entered_unit: null, load_rule: "total" })] });
      mocks.results.set("exercises", [{ data: [{ ...exercise(squat, equipment), equipment }] }]);
      const html = await render();
      expect(html).toContain("measureValue.seconds");
      expect(html).not.toContain("bodyweight");
    });
  }

  it("starts that line with the bar of the last set", async () => {
    arrangeLast(line({ id: squatLine, exercise_id: squat, load_type: "rpe", percent_1rm: null, target_rpe: 8 }), { data: [lastRow({ bar_id: bar, bar_kg: "15.000" })] });
    mocks.results.set("bars", [{ data: [womenBar] }]);
    expect(await option()).toMatchObject({ barId: bar, lastWeight: { weight: 24, barIncluded: true } });
  });

  it("keeps the prescribed weight and its bar on a prescribed line, with the last one only as a reference", async () => {
    arrangeLast(line({ id: squatLine, exercise_id: squat }), { data: [lastRow({ bar_id: bar, bar_kg: "15.000" })] });
    mocks.results.set("bars", [{ data: [womenBar] }]);
    expect(await option()).toMatchObject({ suggestedWeight: 112.5, barId: "", lastWeight: { status: "found", weight: 24 } });
  });

  for (const [name, planned, library] of [
    ["a bodyweight line", {}, { equipment: "bodyweight" }],
    ["a bodyweight line on an exercise that says nothing about its load", {}, {}],
    ["a bodyweight line on a pull-up bar", {}, { equipment: "pull_up_bar" }],
    ["a line added to the body weight", { load_rule: "added_to_bodyweight" }, { equipment: "dumbbell" }],
    ["an effort line added to the body weight", { load_rule: "added_to_bodyweight", load_type: "rpe", target_rpe: 8 }, {}],
  ] as const) {
    it(`never prefills ${name}: the weight stays optional with the usual bar, the last one is a reference (issue 315)`, async () => {
      arrangeLast({ ...goblet, ...planned }, { data: [lastRow({ bar_id: bar, bar_kg: "15.000" })] }, { default_bar_id: null, ...library });
      mocks.results.set("bars", [{ data: [womenBar] }]);
      expect(await option()).toMatchObject({ suggestedWeight: null, weightOptional: true, barId: "", lastWeight: { status: "found", weight: 24, prefill: false } });
    });
  }

  it("asks for no weight on an effort run and does not start from an old one (issue 193)", async () => {
    const run = line({ id: squatLine, exercise_id: squat, measure: "meters", load_type: "rpe", percent_1rm: null, target_rpe: 6 });
    arrangeLast(run, { data: [lastRow({})] }, { category: "conditioning", equipment: "machine" });
    expect(await option()).toMatchObject({ suggestedWeight: null, weightOptional: true, lastWeight: { status: "found", prefill: false } });
  });

  it("reads no last weight for a note inside a group, which has no form", async () => {
    const group = (position: number) => ({ group_label: "A", group_position: position, group_rounds: 3, group_rest_seconds: null });
    const lines = [
      line({ id: squatLine, exercise_id: squat, ...group(1) }),
      line({ id: plankLine, exercise_id: plank, position: 2, sets: null, reps_min: null, reps_max: null, load_type: "bodyweight", percent_1rm: null, prescription_text: "easy bike", ...group(2) }),
    ];
    arrange({ planResult: { data: { ...plan, workout_sections: [{ ...plan.workout_sections[0]!, workout_exercises: lines }] } } });
    await render();
    const asked = eqCalls("set_logs").filter(([column]) => column === "exercise_id");
    expect(asked).toEqual([["exercise_id", squat]]);
  });

  it("gives no last weight with no history", async () => {
    arrangeLast(goblet, { data: [] });
    const result = await option();
    expect(result.suggestedWeight).toBeNull();
    expect(result.lastWeight).toBeUndefined();
  });

  it("marks a failed read as unavailable and still shows the workout", async () => {
    arrangeLast(goblet, { error: { code: "57P01" } });
    expect((await option()).lastWeight).toEqual({ status: "unavailable" });
  });

  it("reads no last weight for a free workout", async () => {
    arrange({ workoutId: null });
    await render();
    expect(eqCalls("set_logs").map(([column]) => column)).not.toContain("workout_logs.user_id");
  });
});
