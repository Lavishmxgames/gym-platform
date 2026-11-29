import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The session page reads with the session of the person, through the program of the address and with the owner in every query.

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
      const calls: { method: string; args: unknown[] }[] = [];
      mocks.recorded.push({ table, calls });
      const result = mocks.results.get(table)?.shift() ?? { data: [] };
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "neq", "in", "is", "not", "order", "limit", "maybeSingle"]) {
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
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string, values?: Record<string, unknown>) => (values ? `${key}:${JSON.stringify(values)}` : key) }));
vi.mock("@/app/actions/workouts", () => ({ startPlannedWorkoutAction: () => undefined, discardWorkoutAction: () => undefined }));

import SessionPage from "./[id]/sessions/[workoutId]/page";

const user = "00000000-0000-4000-8000-0000000000a1";
const program = "00000000-0000-4000-8000-0000000000f9";
const workout = "00000000-0000-4000-8000-0000000000d1";
const other = "00000000-0000-4000-8000-0000000000d2";
const exercise = "00000000-0000-4000-8000-0000000000e1";
const lineId = (n: number) => `00000000-0000-4000-8000-00000000011${n}`;

const profile = { data: { display_name: null, locale: "en", weight_unit: "lb", distance_unit: "km", timezone: "UTC" } };
const programRow = { data: { id: program, name: "P", goal: null, status: "active", origin: "manual", created_at: "2026-11-04T00:00:00Z", starts_on: "2026-11-02", ends_on: null } };
const line = (n: number, extra: Record<string, unknown> = {}) => ({
  id: lineId(n), exercise_id: exercise, position: n, sets: 3, reps_min: 6, reps_max: 6, measure: "reps", per_side: false, load_rule: "total", load_type: "fixed_kg", percent_1rm: null, fixed_kg: "100", target_rpe: null, rest_seconds: 120, tempo: null, notes: "Hips back", prescription_text: null, unit_text: null, equipment: "Bar", bar_kg: "20", ...extra,
});
const session = (lines = [line(1), line(2, { sets: null, reps_min: null, reps_max: null, load_type: "bodyweight", fixed_kg: null, prescription_text: "Easy bike 5 min", equipment: null, bar_kg: null, notes: null })]) => ({
  data: {
    id: workout, weekday: 2, title: "Strength B", kind: "gym", program_weeks: { week_number: 1, program_id: program },
    workout_sections: [{ id: lineId(8), position: 1, label: "Main", kind: "strength", duration_minutes: null, workout_exercises: lines }],
  },
});
const exercises = { data: [{ id: exercise, slug: "deadlift", category: "strength", default_bar_id: null, exercise_translations: [{ locale: "en", name: "Deadlift" }] }] };

const setup = (over: Record<string, { data?: unknown; error?: unknown }[]> = {}) => {
  const base: Record<string, { data?: unknown; error?: unknown }[]> = {
    programs: [programRow],
    workouts: [session()],
    program_weeks: [{ data: [{ week_number: 1, phase_id: null }] }],
    profiles: [profile],
    workout_logs: [{ data: [] }, { data: [] }],
    exercises: [exercises],
  };
  for (const [table, rows] of Object.entries({ ...base, ...over })) mocks.results.set(table, rows);
};
const open = async () => JSON.stringify(await SessionPage({ params: Promise.resolve({ locale: "en", id: program, workoutId: workout }) }));
const silent = () => vi.spyOn(console, "error").mockImplementation(() => undefined);

beforeEach(() => {
  mocks.recorded.length = 0;
  mocks.results.clear();
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } } });
  mocks.redirect.mockReset();
  mocks.notFound.mockClear();
});

describe("session page", () => {
  it("answers 404 for the program of someone else and reads nothing else", async () => {
    setup({ programs: [{ data: null }] });
    await expect(open()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.recorded.map((entry) => entry.table)).toEqual(["programs"]);
    expect(mocks.recorded[0]!.calls).toContainEqual({ method: "eq", args: ["user_id", user] });
  });

  it("answers 404 for a session that is not in that program", async () => {
    setup({ workouts: [{ data: null }] });
    await expect(open()).rejects.toThrow("NEXT_NOT_FOUND");
    const query = mocks.recorded.find((entry) => entry.table === "workouts");
    expect(query?.calls).toContainEqual({ method: "eq", args: ["program_weeks.program_id", program] });
    expect(query?.calls).toContainEqual({ method: "eq", args: ["id", workout] });
    expect(mocks.recorded.some((entry) => entry.table === "workout_logs")).toBe(false);
  });

  it("sends a person who is not signed in to the login", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    await SessionPage({ params: Promise.resolve({ locale: "en", id: program, workoutId: workout }) });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
    expect(mocks.recorded).toHaveLength(0);
  });

  describe("a past session (issue 325)", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-11-12T12:00:00Z"));
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    // The routine starts on Monday 2 November and the session is of the Tuesday of its first week, the 3rd
    const routine = (over: Record<string, unknown>) => ({ programs: [{ data: { ...programRow.data, ...over } }] });

    it("offers the planned day, today and the days from the start of the routine", async () => {
      setup();
      const page = await open();
      expect(page).toContain('"planned":{"day":"2026-11-03","text":"Tuesday Nov 3","short":"Nov 3"}');
      expect(page).toContain('"today":{"day":"2026-11-12","text":"Thursday Nov 12","short":"Nov 12"}');
      expect(page).toContain('"min":"2026-11-02","minText":"November 2","maxText":"November 12"');
    });

    it("offers it on a finished routine too", async () => {
      setup(routine({ status: "finished" }));
      expect(await open()).toContain('"planned":{"day":"2026-11-03"');
    });

    it("offers a plain start for today's session, one to come, a draft and a routine with no start", async () => {
      for (const over of [{ starts_on: "2026-11-09" }, { starts_on: "2026-11-11" }, { starts_on: "2026-11-30" }, { status: "draft" }, { starts_on: null }]) {
        mocks.results.clear();
        // The 9th makes the Tuesday the 10th, past. The 11th makes it the 17th, to come
        setup(routine(over));
        const page = await open();
        if (over.starts_on === "2026-11-09") expect(page).toContain('"planned":{"day":"2026-11-10"');
        else expect(page, JSON.stringify(over)).toContain('"past":null');
      }
    });

    it("keeps the error of a day that could not be used", async () => {
      setup();
      const page = JSON.stringify(await SessionPage({ params: Promise.resolve({ locale: "en", id: program, workoutId: workout }), searchParams: Promise.resolve({ error: "invalid_day" }) }));
      expect(page).toContain("errors.invalid_day");
    });
  });

  it("stops when the session, the program or the profile cannot be read", async () => {
    setup({ profiles: [{ error: { code: "57P01" } }] });
    await expect(open()).rejects.toThrow(/unavailable/);
    mocks.results.clear();
    setup({ workouts: [{ error: { code: "57P01" } }] });
    await expect(open()).rejects.toThrow(/unavailable/);
    mocks.results.clear();
    setup({ workouts: [{ data: { id: "nope" } }] });
    await expect(open()).rejects.toThrow(/unavailable/);
  });

  it("shows no load for a line with no weight on an externally loaded exercise, and bodyweight on a bodyweight one (issue 315)", async () => {
    const bare = line(1, { load_type: "bodyweight", fixed_kg: null, equipment: null, bar_kg: null });
    const read = async (equipment: string) => {
      mocks.results.clear();
      setup({ workouts: [session([bare])], exercises: [{ data: [{ ...exercises.data[0], equipment }] }] });
      return open();
    };
    expect(await read("barbell")).toContain('"detail":""');
    expect(await read("bodyweight")).toContain('"detail":"bodyweight"');
    expect(mocks.recorded.find((entry) => entry.table === "exercises")?.calls[0]?.args[0]).toContain("equipment, default_load_rule");
  });

  it("numbers the blocks, gives a lift the prescription number and the load in the unit of the person, and a note no number", async () => {
    setup();
    const page = await open();
    expect(page).toContain('"number":1,"label":"Main"');
    expect(page).toContain('"kind":"lift"');
    expect(page).toContain('"name":"Deadlift"');
    expect(page).toContain('"amount":"amount:{\\"sets\\":3');
    // 100 kg in the pounds of the profile, the same rounding as everywhere
    expect(page).toMatch(/"detail":"[0-9.]+ lb"/);
    expect(page).toContain('"cue":"Hips back"');
    expect(page).toMatch(/"kind":"note","id":"[^"]*","note":"text","name":"Deadlift","text":"Easy bike 5 min"/);
  });

  it("reads the maxes and the exercises of the own person for the lines of this session only", async () => {
    setup();
    await open();
    const maxes = mocks.recorded.find((entry) => entry.table === "one_rep_maxes");
    expect(maxes?.calls).toContainEqual({ method: "eq", args: ["user_id", user] });
    expect(maxes?.calls.find((call) => call.method === "in")?.args).toEqual(["exercise_id", [exercise]]);
    expect(mocks.recorded.find((entry) => entry.table === "exercises")?.calls.find((call) => call.method === "in")?.args).toEqual(["id", [exercise]]);
  });

  it("fails closed when the profile is not readable as a profile: no load and no bar weight, never a kilogram fallback", async () => {
    setup({ profiles: [{ data: null }] });
    const page = await open();
    expect(page).not.toMatch(/kg|lb/);
    expect(page).not.toContain("barWeight");
    expect(page).toContain('"detail":""');
    expect(page).toContain("Easy bike 5 min");
  });

  describe("start panel states", () => {
    const openLog = (workoutId: string | null) => ({ id: "00000000-0000-4000-8000-0000000000b1", workout_id: workoutId, performed_on: "2026-11-09", started_at: "2026-11-09T18:42:00Z", workouts: { title: "Other" }, set_logs: [{ exercise_id: lineId(1), workout_exercise_id: lineId(1) }] });

    it("is Start when nothing is open", async () => {
      setup();
      expect(await open()).toContain('"action":{"kind":"start"}');
    });

    it("is Continue when this session is open, counting the lines that have sets", async () => {
      setup({ workout_logs: [{ data: [openLog(workout)] }, { data: [] }] });
      const page = await open();
      expect(page).toContain('"action":{"kind":"continue"}');
      expect(page).toContain('"started":1');
      expect(page).toContain('"total":1');
    });

    it("says another session is open and offers Continue for that one", async () => {
      setup({ workout_logs: [{ data: [openLog(other)] }, { data: [] }] });
      const page = await open();
      expect(page).toContain('"action":{"kind":"other"}');
      expect(page).toContain('"started":0');
    });

    it("shows a finished session with the link to its log, and no start", async () => {
      setup({ workout_logs: [{ data: [] }, { data: [{ id: "00000000-0000-4000-8000-0000000000b2" }] }] });
      const page = await open();
      expect(page).toContain('"action":{"kind":"finished"}');
      expect(page).toContain('"finishedLogId":"00000000-0000-4000-8000-0000000000b2"');
    });

    it("cannot be logged here when it is not a gym session", async () => {
      const run = session();
      (run.data as { kind: string }).kind = "run";
      setup({ workouts: [run] });
      expect(await open()).toContain('"action":{"kind":"none"}');
    });

    it("asks for the open workout and the finished one of the own person", async () => {
      setup();
      await open();
      const logs = mocks.recorded.filter((entry) => entry.table === "workout_logs");
      expect(logs).toHaveLength(2);
      for (const entry of logs) expect(entry.calls).toContainEqual({ method: "eq", args: ["user_id", user] });
      expect(logs[1]!.calls).toContainEqual({ method: "eq", args: ["workout_id", workout] });
    });
  });

  describe("each block fails on its own", () => {
    it("keeps the blocks and fails the start panel when the open workout cannot be read, with no start offered", async () => {
      const trace = silent();
      setup({ workout_logs: [{ error: { code: "42501", message: "detail" } }, { data: [] }] });
      const page = await open();
      expect(page).toContain('"model":{"ok":false}');
      expect(page).toContain('"kind":"lift"');
      expect(page).not.toContain('"action"');
      expect(trace).toHaveBeenCalledWith("block failed", { block: "open-workout", code: "42501" });
      trace.mockRestore();
    });

    it("keeps the start panel and fails the blocks when the exercises cannot be read", async () => {
      const trace = silent();
      setup({ exercises: [{ error: { code: "42501" } }] });
      const page = await open();
      expect(page).toContain('"blocks":{"ok":false}');
      expect(page).toContain('"action":{"kind":"start"}');
      expect(trace).toHaveBeenCalledWith("block failed", { block: "exercises", code: "42501" });
      trace.mockRestore();
    });

    it("fails the blocks, and not the page, when the maxes cannot be read: a load computed without them would be wrong", async () => {
      const trace = silent();
      setup({ one_rep_maxes: [{ error: { code: "42501" } }] });
      expect(await open()).toContain('"blocks":{"ok":false}');
      trace.mockRestore();
    });
  });
});
