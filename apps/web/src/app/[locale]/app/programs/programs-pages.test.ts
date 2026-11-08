import { beforeEach, describe, expect, it, vi } from "vitest";

// The pages read with the session of the person. Row level security also lets a coach with consent read the
// programs of a client, so every query that starts from a program must name the owner itself.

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
      for (const method of ["select", "eq", "neq", "in", "not", "order", "limit", "maybeSingle"]) {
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
  getTranslations: async () => (key: string) => key,
}));
vi.mock("@/components/program-form", () => ({ ProgramForm: () => null }));
vi.mock("@/app/actions/programs", () => ({ deleteProgramAction: () => undefined, activateProgramAction: () => ({}), finishProgramAction: () => ({}) }));

import ProgramPage from "./[id]/page";
import ProgramsPage from "./page";

const user = "00000000-0000-4000-8000-0000000000a1";
const foreign = "00000000-0000-4000-8000-0000000000f9";

const eqCalls = (table: string) =>
  mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls.filter((call) => call.method === "eq").map((call) => call.args));

beforeEach(() => {
  mocks.recorded.length = 0;
  mocks.results.clear();
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } } });
  mocks.redirect.mockReset();
  mocks.notFound.mockClear();
});

describe("programs list", () => {
  it("asks only for the programs of the signed in person", async () => {
    await ProgramsPage({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve({}) });
    expect(eqCalls("programs")).toContainEqual(["user_id", user]);
  });

  it("shows an error and not an empty list when the query fails", async () => {
    mocks.results.set("programs", [{ error: { code: "57P01" } }]);
    await expect(ProgramsPage({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve({}) })).rejects.toThrow(/unavailable/);
  });

  it("sends a person who is not signed in to the login", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    await ProgramsPage({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve({}) });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.recorded).toHaveLength(0);
  });
});

describe("program detail", () => {
  const open = (id: string, week?: string | string[]) =>
    ProgramPage({ params: Promise.resolve({ locale: "es", id }), searchParams: Promise.resolve(week === undefined ? {} : { week }) });

  it("answers 404 for the program of someone else and reads nothing else", async () => {
    mocks.results.set("programs", [{ data: null }]);
    await expect(open(foreign)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(eqCalls("programs")).toEqual(expect.arrayContaining([["id", foreign], ["user_id", user]]));
    expect(mocks.recorded.map((entry) => entry.table)).toEqual(["programs"]);
  });

  it("answers 404 for an id that is not a uuid without any query", async () => {
    await expect(open("not-a-uuid")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.recorded).toHaveLength(0);
  });

  it("shows an empty week and not a server error when the week disappears between queries", async () => {
    mocks.results.set("programs", [
      { data: { id: foreign, name: "P", goal: null, status: "draft", origin: "manual", created_at: "2026-11-04T00:00:00Z" } },
    ]);
    mocks.results.set("program_weeks", [{ data: [{ week_number: 1, phase_id: null }] }, { data: null }]);
    await expect(open(foreign, ["1", "2"])).resolves.toBeTruthy();
  });

  it("looks only for the exercises and maxes of the own person that the week uses", async () => {
    const line = "00000000-0000-4000-8000-0000000000d1";
    const exercise = "00000000-0000-4000-8000-0000000000e1";
    mocks.results.set("programs", [
      { data: { id: foreign, name: "P", goal: null, status: "draft", origin: "manual", created_at: "2026-11-04T00:00:00Z" } },
    ]);
    mocks.results.set("program_weeks", [
      { data: [{ week_number: 1, phase_id: null }] },
      {
        data: {
          id: line,
          week_number: 1,
          notes: null,
          workouts: [
            {
              id: line,
              weekday: 1,
              title: "A",
              kind: "gym",
              workout_sections: [
                {
                  id: line,
                  position: 1,
                  label: "Main",
                  kind: "strength",
                  duration_minutes: null,
                  workout_exercises: [
                    { id: line, exercise_id: exercise, position: 1, sets: 4, reps_min: 5, reps_max: 5, measure: "reps", per_side: false, load_rule: "total", load_type: "percent_1rm", percent_1rm: 0, fixed_kg: null, target_rpe: null, rest_seconds: null, tempo: null, notes: null },
                  ],
                },
              ],
            },
          ],
        },
      },
    ]);
    // A stored percent of zero must not break the page
    const page = JSON.stringify(await open(foreign));
    // The session offers to start a workout linked to it, and to come back to this program if it fails
    expect(page).toContain('"name":"workoutId"');
    expect(page).toContain('"name":"programId"');
    const maxes = mocks.recorded.find((entry) => entry.table === "one_rep_maxes");
    expect(maxes?.calls.filter((call) => call.method === "eq").map((call) => call.args)).toContainEqual(["user_id", user]);
    expect(maxes?.calls.find((call) => call.method === "in")?.args).toEqual(["exercise_id", [exercise]]);
    expect(mocks.recorded.find((entry) => entry.table === "exercises")?.calls.find((call) => call.method === "in")?.args).toEqual(["id", [exercise]]);
  });

  it("asks for the core level and the measure columns, and shows the level, the measure and the side", async () => {
    const id = "00000000-0000-4000-8000-0000000000d1";
    const exercise = "00000000-0000-4000-8000-0000000000e1";
    mocks.results.set("programs", [{ data: { id: foreign, name: "P", goal: null, status: "draft", origin: "manual", created_at: "2026-11-04T00:00:00Z" } }]);
    mocks.results.set("program_weeks", [
      { data: [{ week_number: 1, phase_id: null }] },
      {
        data: {
          id,
          week_number: 1,
          notes: null,
          core_level: 4,
          workouts: [
            {
              id,
              weekday: 2,
              title: "A",
              kind: "gym",
              workout_sections: [
                {
                  id,
                  position: 1,
                  label: "Core",
                  kind: "core",
                  duration_minutes: null,
                  workout_exercises: [
                    { id, exercise_id: exercise, position: 1, sets: 3, reps_min: 60, reps_max: 60, measure: "seconds", per_side: true, load_rule: "combined", load_type: "bodyweight", percent_1rm: null, fixed_kg: null, target_rpe: null, rest_seconds: 45, tempo: null, notes: null },
                  ],
                },
              ],
            },
          ],
        },
      },
    ]);
    const page = JSON.stringify(await open(foreign));
    const select = mocks.recorded.filter((entry) => entry.table === "program_weeks").flatMap((entry) => entry.calls).find((call) => call.method === "select" && String(call.args[0]).includes("workouts("));
    expect(String(select?.args[0])).toContain("core_level");
    expect(String(select?.args[0])).toContain("measure, per_side, load_rule");
    expect(page).toContain("coreLevel");
    // The words of the measure and the side are checked with the real messages in prescription-wording.test.ts
    expect(page).toContain("loadRules.combined");
  });

  it("keeps showing a week from before the core level existed, with no level line", async () => {
    mocks.results.set("programs", [{ data: { id: foreign, name: "P", goal: null, status: "draft", origin: "manual", created_at: "2026-11-04T00:00:00Z" } }]);
    mocks.results.set("program_weeks", [
      { data: [{ week_number: 1, phase_id: null }] },
      { data: { id: foreign, week_number: 1, notes: "Note", core_level: null, workouts: [] } },
    ]);
    const page = JSON.stringify(await open(foreign));
    expect(page).toContain("Note");
    expect(page).not.toContain("coreLevel");
  });
});

describe("program activation on the detail page", () => {
  const open = (id: string) => ProgramPage({ params: Promise.resolve({ locale: "es", id }), searchParams: Promise.resolve({}) });
  const row = (status: string, extra: Record<string, unknown> = {}) => ({
    data: { id: foreign, name: "P", goal: null, status, origin: "manual", created_at: "2026-11-04T00:00:00Z", starts_on: null, ends_on: null, ...extra },
  });

  it("looks for the other active program of the own person only when the program is a draft, and passes its name on", async () => {
    mocks.results.set("programs", [row("draft"), { data: { id: "00000000-0000-4000-8000-0000000000aa", name: "Old block" } }]);
    const page = JSON.stringify(await open(foreign));
    const tables = mocks.recorded.filter((entry) => entry.table === "programs");
    expect(tables).toHaveLength(2);
    const second = tables[1]!.calls;
    expect(second).toContainEqual({ method: "eq", args: ["user_id", user] });
    expect(second).toContainEqual({ method: "eq", args: ["status", "active"] });
    expect(second).toContainEqual({ method: "neq", args: ["id", foreign] });
    expect(page).toContain("Old block");
    expect(page).toContain("otherActiveName");
  });

  it("does not look for another program when this one is already active or finished", async () => {
    for (const status of ["active", "finished"]) {
      mocks.recorded.length = 0;
      mocks.results.set("programs", [row(status, { starts_on: "2026-11-02" })]);
      await open(foreign);
      expect(mocks.recorded.filter((entry) => entry.table === "programs")).toHaveLength(1);
    }
  });

  it("gives the section a window of 14 days back to 90 days ahead of today in the time zone of the profile", async () => {
    mocks.results.set("programs", [row("draft")]);
    mocks.results.set("profiles", [{ data: { display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: "Pacific/Kiritimati" } }]);
    const page = JSON.parse(JSON.stringify(await open(foreign))) as unknown;
    const text = JSON.stringify(page);
    const min = /"min":"(\d{4}-\d{2}-\d{2})"/.exec(text)?.[1] ?? "";
    const max = /"max":"(\d{4}-\d{2}-\d{2})"/.exec(text)?.[1] ?? "";
    const today = /"today":"(\d{4}-\d{2}-\d{2})"/.exec(text)?.[1] ?? "";
    expect(today).toMatch(/^\d{4}/);
    expect((Date.parse(max) - Date.parse(min)) / 86_400_000).toBe(104);
    expect((Date.parse(today) - Date.parse(min)) / 86_400_000).toBe(14);
  });
});
