import { dayInTimeZone, shiftDay } from "@gym/shared";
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
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));
vi.mock("@/components/program-form", () => ({ ProgramForm: () => null }));
vi.mock("@/app/actions/programs", () => ({ deleteProgramAction: () => undefined, activateProgramAction: () => ({}), finishProgramAction: () => ({}) }));
vi.mock("@/app/actions/workouts", () => ({ startPlannedWorkoutAction: () => undefined, discardWorkoutAction: () => undefined }));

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

const silent = () => vi.spyOn(console, "error").mockImplementation(() => undefined);

describe("programs list", () => {
  const list = async () => JSON.stringify(await ProgramsPage({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve({}) }));

  it("asks only for the programs of the signed in person", async () => {
    await list();
    expect(eqCalls("programs")).toContainEqual(["user_id", user]);
  });

  it("shows an error state and not an empty list when the query fails, and traces only the block and the code", async () => {
    const trace = silent();
    mocks.results.set("programs", [{ error: { code: "57P01", message: "secret detail" } }]);
    expect(await list()).toContain('"model":{"ok":false}');
    expect(trace).toHaveBeenCalledWith("block failed", { block: "programs", code: "57P01" });
    trace.mockRestore();
  });

  it("stops when the profile cannot be read, because today is not known", async () => {
    mocks.results.set("profiles", [{ error: { code: "57P01" } }]);
    await expect(list()).rejects.toThrow(/unavailable/);
  });

  it("sends a person who is not signed in to the login", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    await ProgramsPage({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve({}) });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.recorded).toHaveLength(0);
  });

  describe("with programs", () => {
    const a = "00000000-0000-4000-8000-0000000000a1";
    const b = "00000000-0000-4000-8000-0000000000b2";
    const c = "00000000-0000-4000-8000-0000000000c3";
    const row = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
      id,
      name: `P ${id.slice(-2)}`,
      goal: null,
      status,
      origin: "manual",
      created_at: "2026-11-04T00:00:00Z",
      starts_on: null,
      ends_on: null,
      program_weeks: [{ week_number: 1 }, { week_number: 2 }],
      ...extra,
    });

    it("groups them into the active one, drafts and finished, and keeps the active card when its progress fails", async () => {
      const trace = silent();
      mocks.results.set("programs", [{ data: [row(a, "active", { starts_on: "2026-11-02" }), row(b, "draft"), row(c, "finished")] }, { error: { code: "42501" } }]);
      const page = await list();
      expect(page).toContain(`"active":{"program":{"id":"${a}"`);
      expect(page).toContain('"progress":{"ok":false}');
      expect(page).toMatch(/"drafts":\[\{"id":"[^"]*b2"/);
      expect(page).toMatch(/"finished":\[\{"id":"[^"]*c3"/);
      expect(trace).toHaveBeenCalledWith("block failed", { block: "program-plan", code: "42501" });
      trace.mockRestore();
    });

    it("asks for the finished workouts of the active program of the own person only", async () => {
      mocks.results.set("programs", [{ data: [row(a, "active", { starts_on: "2026-11-02" })] }, { data: { program_weeks: [] } }]);
      await list();
      const logs = mocks.recorded.find((entry) => entry.table === "workout_logs");
      expect(logs?.calls).toContainEqual({ method: "eq", args: ["user_id", user] });
      expect(logs?.calls).toContainEqual({ method: "eq", args: ["workouts.program_weeks.program_id", a] });
      expect(eqCalls("programs")).toContainEqual(["id", a]);
    });

    it("reads no plan and no logs when nothing is active", async () => {
      mocks.results.set("programs", [{ data: [row(b, "draft")] }]);
      await list();
      expect(mocks.recorded.some((entry) => entry.table === "workout_logs")).toBe(false);
    });
  });
});

describe("program detail", () => {
  const open = (id: string, week?: string | string[]) =>
    ProgramPage({ params: Promise.resolve({ locale: "es", id }), searchParams: Promise.resolve(week === undefined ? {} : { week }) });
  const programRow = { data: { id: foreign, name: "P", goal: null, status: "draft", origin: "manual", created_at: "2026-11-04T00:00:00Z", starts_on: null, ends_on: null } };
  const wid = "00000000-0000-4000-8000-0000000000d1";
  const weekRow = (extra: Record<string, unknown> = {}, weekday = 1) => ({
    id: wid,
    week_number: 1,
    notes: null,
    core_level: null,
    label: null,
    target_run_km: null,
    workouts: [{ id: wid, weekday, title: "A", kind: "gym", workout_sections: [{ id: wid, position: 1, label: "Main", kind: "strength", duration_minutes: null, workout_exercises: [{ id: wid, sets: 3, reps_min: 5 }] }] }],
    ...extra,
  });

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
    mocks.results.set("programs", [programRow]);
    mocks.results.set("program_weeks", [{ data: [{ week_number: 1, phase_id: null }] }, { data: null }]);
    await expect(open(foreign, ["1", "2"])).resolves.toBeTruthy();
  });

  it("reads no exercises and no maxes: the prescription is read by the session page", async () => {
    mocks.results.set("programs", [programRow]);
    mocks.results.set("program_weeks", [{ data: [{ week_number: 1, phase_id: null }] }, { data: weekRow() }]);
    await open(foreign);
    expect(mocks.recorded.some((entry) => ["exercises", "one_rep_maxes"].includes(entry.table))).toBe(false);
    const week = mocks.recorded.filter((entry) => entry.table === "program_weeks")[1];
    expect(week?.calls).toContainEqual({ method: "eq", args: ["program_id", foreign] });
    expect(week?.calls).toContainEqual({ method: "eq", args: ["week_number", 1] });
  });

  it("opens the day of the address, one day at a time, with no start form on the page", async () => {
    mocks.results.set("programs", [programRow]);
    mocks.results.set("program_weeks", [{ data: [{ week_number: 1, phase_id: null }, { week_number: 2, phase_id: null }] }, { data: weekRow({}, 3) }]);
    const page = JSON.stringify(await ProgramPage({ params: Promise.resolve({ locale: "es", id: foreign }), searchParams: Promise.resolve({ week: "1", day: "3" }) }));
    expect(page).toContain('"selected":{"name":"Miércoles"');
    expect(page).toContain(`"id":"${wid}","title":"A"`);
    expect(page).not.toContain('"name":"workoutId"');
  });

  it("opens on the CURRENT week of a dated active routine when the address names no valid week", async () => {
    const start = new Date(Date.now() - 21 * 86_400_000).toISOString().slice(0, 10);
    for (const week of [undefined, "99", "x"]) {
      mocks.recorded.length = 0;
      mocks.results.set("programs", [{ data: { ...programRow.data, status: "active", starts_on: start } }]);
      mocks.results.set("program_weeks", [{ data: [1, 2, 3, 4, 5, 6].map((n) => ({ week_number: n, phase_id: null })) }, { data: weekRow() }]);
      await ProgramPage({ params: Promise.resolve({ locale: "es", id: foreign }), searchParams: Promise.resolve(week === undefined ? {} : { week }) });
      const query = mocks.recorded.filter((entry) => entry.table === "program_weeks")[1];
      expect(query?.calls, String(week)).toContainEqual({ method: "eq", args: ["week_number", 4] });
    }
  });

  it("keeps the week of the address over the current one, and opens the first week of a draft", async () => {
    const start = new Date(Date.now() - 21 * 86_400_000).toISOString().slice(0, 10);
    mocks.results.set("programs", [{ data: { ...programRow.data, status: "active", starts_on: start } }]);
    mocks.results.set("program_weeks", [{ data: [1, 2, 3, 4].map((n) => ({ week_number: n, phase_id: null })) }, { data: weekRow() }]);
    await open(foreign, "2");
    expect(mocks.recorded.filter((entry) => entry.table === "program_weeks")[1]?.calls).toContainEqual({ method: "eq", args: ["week_number", 2] });
    mocks.recorded.length = 0;
    mocks.results.set("programs", [programRow, { data: null }]);
    mocks.results.set("program_weeks", [{ data: [1, 2, 3, 4].map((n) => ({ week_number: n, phase_id: null })) }, { data: weekRow() }]);
    await open(foreign);
    expect(mocks.recorded.filter((entry) => entry.table === "program_weeks")[1]?.calls).toContainEqual({ method: "eq", args: ["week_number", 1] });
  });

  it("fails closed when the other active routine comes back in a shape that does not fit: no plain Activate form", async () => {
    const trace = silent();
    mocks.results.set("programs", [programRow, { data: { id: "not a uuid", name: 7 } }]);
    const page = JSON.stringify(await open(foreign));
    expect(page).not.toContain('"otherActiveName"');
    expect(page).toContain("activationError");
    expect(trace).toHaveBeenCalledWith("block failed", { block: "other-active-program", code: "invalid_shape" });
    trace.mockRestore();
  });

  it("falls back to the first day with a session when the day of the address is wrong", async () => {
    mocks.results.set("programs", [programRow]);
    mocks.results.set("program_weeks", [{ data: [{ week_number: 1, phase_id: null }] }, { data: weekRow({}, 4) }]);
    const page = JSON.stringify(await ProgramPage({ params: Promise.resolve({ locale: "es", id: foreign }), searchParams: Promise.resolve({ day: "99" }) }));
    expect(page).toContain('"selected":{"name":"Jueves"');
  });

  it("gives the week context its note, label, running target and core level, and none for a week from before the core level", async () => {
    mocks.results.set("programs", [programRow]);
    mocks.results.set("program_weeks", [{ data: [{ week_number: 1, phase_id: null }] }, { data: weekRow({ notes: "Note", label: "Heavy", core_level: 4, target_run_km: "12" }) }]);
    const page = JSON.stringify(await open(foreign));
    expect(page).toContain('"notes":"Note"');
    expect(page).toContain('"label":"Heavy"');
    expect(page).toContain('"coreLevel":4');
    expect(page).toContain('"runKm":12');
    mocks.recorded.length = 0;
    mocks.results.set("programs", [programRow]);
    mocks.results.set("program_weeks", [{ data: [{ week_number: 1, phase_id: null }] }, { data: { id: foreign, week_number: 1, notes: "Note", workouts: [] } }]);
    expect(JSON.stringify(await open(foreign))).toContain('"coreLevel":null');
  });

  it("turns a failed week into an error state for that block only, traced with its name and code", async () => {
    const trace = silent();
    mocks.results.set("programs", [programRow]);
    mocks.results.set("program_weeks", [{ data: [{ week_number: 1, phase_id: null }] }, { error: { code: "42501" } }]);
    const page = JSON.stringify(await open(foreign));
    expect(page).toContain('"model":{"ok":false}');
    expect(page).toContain('"weeks":[{"number":1');
    expect(trace).toHaveBeenCalledWith("block failed", { block: "program-week", code: "42501" });
    trace.mockRestore();
  });

  it("turns a week that does not fit its schema into the same error state", async () => {
    const trace = silent();
    mocks.results.set("programs", [programRow]);
    mocks.results.set("program_weeks", [{ data: [{ week_number: 1, phase_id: null }] }, { data: { id: "nope" } }]);
    expect(JSON.stringify(await open(foreign))).toContain('"model":{"ok":false}');
    expect(trace).toHaveBeenCalledWith("block failed", { block: "program-week", code: "invalid_shape" });
    trace.mockRestore();
  });

  it("keeps the week when only its phase fails, and says so in the context", async () => {
    const trace = silent();
    mocks.results.set("programs", [programRow]);
    mocks.results.set("program_phases", [{ error: { code: "42501" } }]);
    mocks.results.set("program_weeks", [{ data: [{ week_number: 1, phase_id: null }] }, { data: weekRow({ notes: "Note" }) }]);
    const page = JSON.stringify(await open(foreign));
    expect(page).toContain('"phase":{"ok":false}');
    expect(page).toContain('"notes":"Note"');
    trace.mockRestore();
  });

  it("does not say done or not done when the finished workouts cannot be read", async () => {
    const trace = silent();
    mocks.results.set("programs", [{ data: { ...programRow.data, status: "active", starts_on: "2026-11-02" } }]);
    mocks.results.set("program_weeks", [{ data: [{ week_number: 1, phase_id: null }] }, { data: weekRow() }]);
    mocks.results.set("workout_logs", [{ error: { code: "42501" } }]);
    const page = JSON.stringify(await open(foreign));
    expect(page).not.toContain('"status":"done"');
    expect(page).not.toContain('"status":"missed"');
    expect(page).not.toContain('"status":"pending"');
    expect(trace).toHaveBeenCalledWith("block failed", { block: "finished-workouts", code: "42501" });
    trace.mockRestore();
  });

  it("marks a session done from a finished workout of the own person", async () => {
    mocks.results.set("programs", [{ data: { ...programRow.data, status: "active", starts_on: "2026-11-02" } }]);
    mocks.results.set("program_weeks", [{ data: [{ week_number: 1, phase_id: null }] }, { data: weekRow() }]);
    mocks.results.set("workout_logs", [{ data: [{ workout_id: wid }] }]);
    expect(JSON.stringify(await open(foreign))).toContain('"status":"done"');
    expect(mocks.recorded.find((entry) => entry.table === "workout_logs")?.calls).toContainEqual({ method: "eq", args: ["user_id", user] });
  });

  it("replaces the activation panel with an error state when the other active program cannot be read", async () => {
    const trace = silent();
    mocks.results.set("programs", [programRow, { error: { code: "42501" } }]);
    const page = JSON.stringify(await open(foreign));
    expect(page).not.toContain('"otherActiveName"');
    expect(page).toContain("activationError");
    trace.mockRestore();
  });

  it("gives a draft the activation panel and an active program the finish control, a finished one neither", async () => {
    for (const [status, expected] of [["draft", 1], ["active", 1], ["finished", 0]] as const) {
      mocks.recorded.length = 0;
      mocks.results.set("programs", [{ data: { ...programRow.data, status, starts_on: "2026-11-02" } }, { data: null }]);
      const page = JSON.stringify(await open(foreign));
      expect((page.match(/"otherActiveName"/g) ?? []).length, status).toBe(expected);
    }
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

  it("gives the section a window that follows the weeks of the program, in the time zone of the profile", async () => {
    mocks.results.set("programs", [row("draft"), { data: null }]);
    mocks.results.set("program_weeks", [{ data: [1, 2, 3, 4].map((week_number) => ({ week_number, phase_id: null })) }]);
    mocks.results.set("profiles", [{ data: { display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: "Pacific/Kiritimati" } }]);
    const text = JSON.stringify(await open(foreign));
    const min = /"min":"(\d{4}-\d{2}-\d{2})"/.exec(text)?.[1] ?? "";
    const max = /"max":"(\d{4}-\d{2}-\d{2})"/.exec(text)?.[1] ?? "";
    const today = /"today":"(\d{4}-\d{2}-\d{2})"/.exec(text)?.[1] ?? "";
    expect(today).toMatch(/^\d{4}/);
    // 4 weeks: today may be the 28th day of the program, so 27 days back, and 90 ahead
    expect((Date.parse(today) - Date.parse(min)) / 86_400_000).toBe(27);
    expect((Date.parse(max) - Date.parse(today)) / 86_400_000).toBe(90);
  });

  it("does not double the period of a goal that ends with one (issue 328)", async () => {
    for (const locale of ["es", "en"]) {
      mocks.results.set("programs", [row("draft", { goal: "Goal." }), { data: null }]);
      const page = JSON.stringify(await ProgramPage({ params: Promise.resolve({ locale, id: foreign }), searchParams: Promise.resolve({}) }));
      expect(page, locale).toContain("Goal. program.weeksCount");
      expect(page, locale).not.toContain("Goal..");
    }
  });

  it("opens an active block that started 26 days ago on its fourth week", async () => {
    mocks.results.set("programs", [row("active", { starts_on: shiftDay(dayInTimeZone("UTC"), -26) })]);
    mocks.results.set("program_weeks", [{ data: [1, 2, 3, 4, 5].map((week_number) => ({ week_number, phase_id: null })) }, { data: null }]);
    await open(foreign);
    expect(eqCalls("program_weeks")).toContainEqual(["week_number", 4]);
  });
});
