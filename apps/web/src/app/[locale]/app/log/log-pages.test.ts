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
      for (const method of ["select", "eq", "in", "not", "order", "limit", "maybeSingle"]) {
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

  it("names the exercise and the number of the set in every delete button", async () => {
    arrange({ sets: [set(1, {}), set(2, { workout_exercise_id: null, exercise_id: plank })] });
    const html = await render();
    expect(html).toContain('deleteSetNamed{\\"number\\":1,\\"name\\":\\"back-squat\\"}');
    expect(html).toContain('deleteSetNamed{\\"number\\":2,\\"name\\":\\"plank\\"}');
    // every delete button is a comfortable touch target
    const buttons = html.match(/"className":"[^"]*","aria-label":"deleteSetNamed/g) ?? [];
    expect(buttons).toHaveLength(2);
    expect(buttons.every((button) => button.includes("min-h-11"))).toBe(true);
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

const finishedAt = "2026-11-04T11:00:00Z";
const sectionsOf = (lineIds: string[]) => ({ data: [{ id: section, workout_exercises: lineIds.map((lineId) => ({ id: lineId })) }] });
const arrangeFinished = (options: { snapshots?: unknown[] | { error: unknown }; sets?: unknown[]; workoutId?: string | null; liveLines?: string[] } = {}) => {
  mocks.results.set("workout_sections", [sectionsOf(options.liveLines ?? [squatLine])]);
  arrange({ ...(options.sets ? { sets: options.sets } : {}), ...(options.workoutId !== undefined ? { workoutId: options.workoutId } : {}), endedAt: finishedAt });
  const snapshots = options.snapshots ?? [snapshotRow()];
  mocks.results.set("workout_log_prescriptions", [Array.isArray(snapshots) ? { data: snapshots } : snapshots]);
};
const tablesRead = () => mocks.recorded.map((entry) => entry.table);

describe("workout page of a finished workout", () => {
  it("compares against the saved prescription and ignores the program and the 1RM of today", async () => {
    arrangeFinished({ sets: [set(1, { load_kg: 92.5, entered_value: 92.5 }), set(2, { reps: 4, load_kg: 112.5 })] });
    const html = await render();
    // The program says 75 percent of 150 kg (112.5 kg) today, the snapshot says 92.5 kg for 5 sets
    expect(html).toContain('percentLoad{\\"percent\\":80,\\"weight\\":\\"92.5 kg\\"}');
    expect(html).not.toContain('112.5 kg\\"}');
    expect(html).toContain('progress{\\"done\\":2,\\"total\\":5}');
    expect(html).toContain("standing.within");
    expect(html).toContain("standing.above");
    expect(html).toContain("savedSession");
    expect(html).toContain("savedNote");
    expect(html).not.toContain("legacyNote");
    expect(tablesRead()).not.toContain("workouts");
    expect(tablesRead()).not.toContain("one_rep_maxes");
  });

  it("asks for the snapshot of this workout, in the order of the session", async () => {
    arrangeFinished();
    await render();
    const entry = mocks.recorded.find((recorded) => recorded.table === "workout_log_prescriptions")!;
    expect(entry.calls.filter((call) => call.method === "eq").map((call) => call.args)).toEqual([["workout_log_id", log]]);
    expect(entry.calls.find((call) => call.method === "order")?.args).toEqual(["line_order"]);
    expect(entry.calls.find((call) => call.method === "select")?.args[0]).toContain("prescribed_load_kg");
  });

  it("still shows the saved prescription after the program was removed, and lists sets without a line apart", async () => {
    arrangeFinished({ workoutId: null, sets: [set(1, { load_kg: 92.5 }), set(2, { workout_exercise_id: null, exercise_id: plank })] });
    const html = await render();
    expect(html).toContain("savedSession");
    expect(html).toContain('progress{\\"done\\":1,\\"total\\":5}');
    expect(html).toContain("plank");
    expect(tablesRead()).not.toContain("workouts");
  });

  it("shows a bodyweight line and a seconds line from the snapshot", async () => {
    arrangeFinished({
      snapshots: [
        snapshotRow(),
        snapshotRow({ workout_exercise_id: plankLine, exercise_id: plank, line_order: 2, sets: 2, reps_min: 30, reps_max: 60, measure: "seconds", per_side: true, load_type: "bodyweight", percent_1rm: null, one_rep_max_kg: null, prescribed_load_kg: null }),
      ],
    });
    const html = await render();
    expect(html).toContain("measureValue.seconds");
    expect(html).toContain("perSide");
    expect(html).toContain("bodyweight");
  });

  it("falls back to the live program with a visible note when no snapshot was saved", async () => {
    arrangeFinished({ snapshots: [], sets: [set(1, {})] });
    const html = await render();
    expect(html).toContain("legacyNote");
    expect(html).toContain("plannedSession");
    expect(html).not.toContain("savedSession");
    expect(html).toContain('percentLoad{\\"percent\\":75,\\"weight\\":\\"112.5 kg\\"}');
    expect(tablesRead()).toContain("workouts");
  });

  it("adds no note to a free workout that is finished", async () => {
    arrangeFinished({ snapshots: [], workoutId: null });
    const html = await render();
    expect(html).not.toContain("legacyNote");
    expect(html).not.toContain("savedSession");
  });

  it("stops the page when the snapshot cannot be read or has an unexpected shape", async () => {
    arrangeFinished({ snapshots: { error: { code: "57P01" } } });
    await expect(render()).rejects.toThrow("workout unavailable");
    arrangeFinished({ snapshots: [snapshotRow({ load_rule: "mystery" })] });
    await expect(render()).rejects.toThrow("workout snapshot unavailable");
  });

  it("has no form to add a set and no button to finish again", async () => {
    arrangeFinished();
    const html = await render();
    expect(html).not.toContain("addSetTo");
    expect(html).not.toContain('"finish"');
  });
});

describe("workout page of an open workout", () => {
  it("offers the discard control with the number of sets, and none once the workout is finished", async () => {
    arrange({ sets: [set(1, {}), set(2, {})] });
    expect(await render()).toContain(`"logId":"${log}","sets":2,"tone":"light"`);
    arrange();
    expect(await render()).toContain(`"logId":"${log}","sets":0`);
    arrangeFinished();
    expect(await render()).not.toContain('"logId"');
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

describe("workout page of a finished workout whose program changed or was deleted", () => {
  it("still matches the sets to the snapshot through the copy of the line id when the line and the program are gone", async () => {
    arrangeFinished({ workoutId: null, sets: [set(1, { workout_exercise_id: null, planned_line_id: squatLine, load_kg: 92.5 }), set(2, { workout_exercise_id: null, planned_line_id: squatLine, reps: 4, load_kg: 80 })] });
    const html = await render();
    expect(html).toContain('progress{\\"done\\":2,\\"total\\":5}');
    expect(html).toContain("standing.within");
    expect(html).toContain("standing.below");
    expect(html).not.toContain("partialNote");
    expect(tablesRead()).not.toContain("workout_sections");
  });

  it("lists a set with no copy of the line id apart, as a free set", async () => {
    arrangeFinished({ sets: [set(1, { workout_exercise_id: null, planned_line_id: null, exercise_id: plank })] });
    const html = await render();
    expect(html).toContain('progress{\\"done\\":0,\\"total\\":5}');
    expect(html).toContain("plank");
  });

  it("shows no partial note when a line was added to the program after the workout ended", async () => {
    arrangeFinished({ liveLines: [squatLine, id(300), id(301)] });
    expect(await render()).not.toContain("partialNote");
  });

  it("shows a partial note when a set answered a line the snapshot does not have", async () => {
    arrangeFinished({ liveLines: [squatLine, plankLine], sets: [set(1, { load_kg: 92.5 }), set(2, { workout_exercise_id: plankLine, planned_line_id: plankLine, exercise_id: plank })] });
    expect(await render()).toContain("partialNote");
  });

  it("shows a visible partial note when the snapshot holds a line the session no longer has, even with the same count", async () => {
    arrangeFinished({ liveLines: [id(300)] });
    const html = await render();
    expect(html).toContain("partialNote");
    // The saved lines are still the ones compared
    expect(html).toContain("savedSession");
    expect(html).toContain('percentLoad{\\"percent\\":80,\\"weight\\":\\"92.5 kg\\"}');
  });

  it("shows no partial note when the lines match, and stops the page if the lines cannot be read", async () => {
    arrangeFinished({ liveLines: [squatLine] });
    expect(await render()).not.toContain("partialNote");
    arrangeFinished();
    mocks.results.set("workout_sections", [{ error: { code: "57P01" } }]);
    await expect(render()).rejects.toThrow("workout unavailable");
  });

  it("never reads the count for an open workout", async () => {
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

describe("workout page of a finished workout with free text lines (issue 142)", () => {
  const freeLine = (overrides: Record<string, unknown> = {}) =>
    snapshotRow({
      sets: null,
      reps_min: null,
      reps_max: null,
      load_type: "bodyweight",
      percent_1rm: null,
      one_rep_max_kg: null,
      prescribed_load_kg: null,
      prescription_text: "10 min easy bike",
      unit_text: "zone 2",
      ...overrides,
    });

  it("asks for the four columns of the saved copy", async () => {
    arrangeFinished({ snapshots: [freeLine()] });
    await render();
    const entry = mocks.recorded.find((recorded) => recorded.table === "workout_log_prescriptions")!;
    const selected = String(entry.calls.find((call) => call.method === "select")?.args[0]);
    for (const column of ["prescription_text", "unit_text", "equipment", "bar_kg"]) expect(selected).toContain(column);
  });

  it("shows the saved text, the unit, the equipment and the bar, and never no prescription", async () => {
    arrangeFinished({ snapshots: [freeLine({ equipment: "Hex bar", bar_kg: "27.50" })] });
    const html = await render();
    expect(html).toContain("10 min easy bike · zone 2");
    expect(html).toContain("Hex bar");
    expect(html).toContain("barWeight");
    expect(html).not.toContain("noPrescription");
    expect(html).toContain("savedSession");
  });

  it("shows the text next to sets and reps when the line has both", async () => {
    arrangeFinished({ snapshots: [snapshotRow({ prescription_text: "heavy single at the end" })] });
    const html = await render();
    expect(html).toContain("heavy single at the end");
    expect(html).toContain("setsReps");
  });

  it("still renders a copy saved before the migration, with null or missing values", async () => {
    arrangeFinished({ snapshots: [snapshotRow({ prescription_text: null, unit_text: null, equipment: null, bar_kg: null })] });
    const withNull = await render();
    expect(withNull).toContain('percentLoad{\\"percent\\":80,\\"weight\\":\\"92.5 kg\\"}');
    expect(withNull).not.toContain("barWeight");
    expect(withNull).not.toContain("noPrescription");
    arrangeFinished({ snapshots: [snapshotRow()] });
    const missing = await render();
    expect(missing).toContain('percentLoad{\\"percent\\":80,\\"weight\\":\\"92.5 kg\\"}');
  });

  it("shows an old line with no data at all as no prescription, as it always did", async () => {
    arrangeFinished({ snapshots: [snapshotRow({ sets: null, reps_min: null, reps_max: null, load_type: "rpe", target_rpe: null, percent_1rm: null, prescribed_load_kg: null, one_rep_max_kg: null })] });
    expect(await render()).toContain("noPrescription");
  });
});
