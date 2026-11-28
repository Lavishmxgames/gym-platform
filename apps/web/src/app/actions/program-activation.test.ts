import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Result = { data?: unknown; error?: unknown };

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
  redirect: vi.fn(),
  revalidatePath: vi.fn(),
  queues: new Map<string, Result[]>(),
  calls: [] as unknown[][],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    rpc: mocks.rpc,
    from: (table: string) => {
      const result = mocks.queues.get(table)?.shift() ?? {};
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "maybeSingle"]) {
        builder[method] = (...args: unknown[]) => {
          mocks.calls.push([table, method, ...args]);
          return builder;
        };
      }
      // Unless a test queues something else, the program is there with two weeks
      const fallback = table === "programs" ? { program_weeks: [{ week_number: 1 }, { week_number: 2 }] } : null;
      builder.then = (resolve: (value: Result) => unknown) => resolve({ data: fallback, error: null, ...result });
      return builder;
    },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { activateProgramAction, finishProgramAction } from "./programs";

const user = "00000000-0000-4000-8000-0000000000a1";
const program = "00000000-0000-4000-8000-0000000000c3";
const previous = "00000000-0000-4000-8000-0000000000d4";

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

// 2026-11-08 12:00 UTC: today is 2026-11-08 in UTC, and the window of a program of two weeks goes from 2026-10-25 to 2027-02-06
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-08T12:00:00Z"));
  mocks.queues.clear();
  mocks.calls.length = 0;
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } }, error: null });
  mocks.rpc.mockReset().mockResolvedValue({ data: previous, error: null });
  mocks.redirect.mockReset();
  mocks.revalidatePath.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("activateProgramAction", () => {
  it("rejects a bad id or a bad day before touching the database", async () => {
    for (const fields of [
      { programId: "nope", startsOn: "2026-11-08" },
      { programId: program, startsOn: "2026-02-30" },
      { programId: program, startsOn: "" },
      { startsOn: "2026-11-08" },
    ]) {
      expect(await activateProgramAction({}, form(fields))).toEqual({ error: "invalid_input" });
    }
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("sends a person who is not signed in to the login", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await activateProgramAction({}, form({ programId: program, startsOn: "2026-11-08" }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("calls activate_program with the program and the day only, never an owner, and ignores forged fields", async () => {
    const result = await activateProgramAction({}, form({ programId: program, startsOn: "2026-11-08", userId: "x", status: "active" }));
    expect(result).toEqual({ saved: true });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("activate_program", { p_program: program, p_starts_on: "2026-11-08" });
  });

  it("revalidates the programs, the program page and the dashboard", async () => {
    await activateProgramAction({}, form({ programId: program, startsOn: "2026-11-08" }));
    expect(mocks.revalidatePath.mock.calls.map((call) => call[0])).toEqual(["/es/app/programs", `/es/app/programs/${program}`, "/es/app"]);
  });

  it("checks the window with the time zone of the profile, and accepts the edge days", async () => {
    // 2026-11-08 12:00 UTC is already 2026-11-09 in Pacific/Kiritimati: its window starts on 2026-10-26
    mocks.queues.set("profiles", [{ data: { timezone: "Pacific/Kiritimati" } }]);
    expect(await activateProgramAction({}, form({ programId: program, startsOn: "2026-10-25" }))).toEqual({ error: "out_of_window" });
    mocks.queues.set("profiles", [{ data: { timezone: "Pacific/Kiritimati" } }]);
    expect(await activateProgramAction({}, form({ programId: program, startsOn: "2026-10-26" }))).toEqual({ saved: true });
    // UTC when there is no profile row, or the zone does not exist
    expect(await activateProgramAction({}, form({ programId: program, startsOn: "2026-10-25" }))).toEqual({ saved: true });
    mocks.queues.set("profiles", [{ data: { timezone: "Mars/Olympus" } }]);
    expect(await activateProgramAction({}, form({ programId: program, startsOn: "2027-02-06" }))).toEqual({ saved: true });
    expect(await activateProgramAction({}, form({ programId: program, startsOn: "2027-02-07" }))).toEqual({ error: "out_of_window" });
    expect(await activateProgramAction({}, form({ programId: program, startsOn: "2026-10-24" }))).toEqual({ error: "out_of_window" });
  });

  it("lets the start go back as far as the weeks of the own program allow, and no further", async () => {
    const weeks = (n: number) => [{ data: { program_weeks: Array.from({ length: n }, (_, i) => ({ week_number: i + 1 })) } }];
    // 26 days back fits a block of 4 weeks
    mocks.queues.set("programs", weeks(4));
    expect(await activateProgramAction({}, form({ programId: program, startsOn: "2026-10-13" }))).toEqual({ saved: true });
    expect(mocks.calls).toContainEqual(["programs", "eq", "id", program]);
    expect(mocks.calls).toContainEqual(["programs", "eq", "user_id", user]);
    mocks.rpc.mockClear();
    for (const [total, day] of [[4, "2026-10-11"], [3, "2026-10-18"], [2, "2026-10-24"], [1, "2026-10-24"], [0, "2026-10-24"]] as const) {
      mocks.queues.set("programs", weeks(total));
      expect(await activateProgramAction({}, form({ programId: program, startsOn: day })), `${total} ${day}`).toEqual({ error: "out_of_window" });
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
    // The first day inside: 20 days back for 3 weeks, and the floor of 14 days for 2, 1 and no weeks
    for (const [total, day] of [[3, "2026-10-19"], [2, "2026-10-25"], [1, "2026-10-25"], [0, "2026-10-25"]] as const) {
      mocks.queues.set("programs", weeks(total));
      expect(await activateProgramAction({}, form({ programId: program, startsOn: day })), `${total} ${day}`).toEqual({ saved: true });
    }
  });

  it("does not call the database function when the program is not the person's or cannot be read", async () => {
    for (const [result, expected] of [
      [{ data: null }, "not_found"],
      [{ error: { code: "57P01" } }, "unavailable"],
      [{ data: { program_weeks: null } }, "unavailable"],
    ] as const) {
      mocks.queues.set("programs", [result]);
      expect(await activateProgramAction({}, form({ programId: program, startsOn: "2026-11-08" }))).toEqual({ error: expected });
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("maps the answers of the database to clear errors", async () => {
    const cases: [{ code?: string; message?: string }, string][] = [
      [{ code: "23514", message: "start_out_of_window: a start in the past is at most 14 days back unless today still falls inside the program" }, "out_of_window"],
      [{ code: "23514", message: "program_finished: a finished program cannot be activated" }, "program_finished"],
      [{ code: "23514", message: "invalid_input: a program is required" }, "invalid_input"],
      [{ code: "P0002", message: "program_not_found" }, "not_found"],
      [{ code: "23505", message: "duplicate key value violates unique constraint" }, "conflict"],
      [{ code: "503", message: "boom" }, "unavailable"],
      [{ message: "fetch failed" }, "unavailable"],
      [{ code: "42501", message: "not signed in" }, "session"],
      [{ code: "42501", message: "permission denied for table programs" }, "save_failed"],
    ];
    for (const [error, expected] of cases) {
      mocks.rpc.mockResolvedValueOnce({ data: null, error });
      expect(await activateProgramAction({}, form({ programId: program, startsOn: "2026-11-08" })), JSON.stringify(error)).toEqual({ error: expected });
    }
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("reports an outage when the request throws or the profile cannot be read", async () => {
    mocks.rpc.mockRejectedValueOnce(new Error("network"));
    expect(await activateProgramAction({}, form({ programId: program, startsOn: "2026-11-08" }))).toEqual({ error: "unavailable" });
    mocks.queues.set("profiles", [{ error: { code: "500" } }]);
    expect(await activateProgramAction({}, form({ programId: program, startsOn: "2026-11-08" }))).toEqual({ error: "unavailable" });
  });
});

describe("finishProgramAction", () => {
  it("rejects a bad id", async () => {
    expect(await finishProgramAction({}, form({ programId: "nope" }))).toEqual({ error: "invalid_input" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("sends a person who is not signed in to the login", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await finishProgramAction({}, form({ programId: program }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("calls finish_program with the program only and refreshes the screens", async () => {
    expect(await finishProgramAction({}, form({ programId: program, userId: "x" }))).toEqual({ saved: true });
    expect(mocks.rpc).toHaveBeenCalledWith("finish_program", { p_program: program });
    expect(mocks.revalidatePath).toHaveBeenCalledTimes(3);
  });

  it("maps a missing program and an outage", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "P0002", message: "program_not_found" } });
    expect(await finishProgramAction({}, form({ programId: program }))).toEqual({ error: "not_found" });
    mocks.rpc.mockRejectedValueOnce(new Error("network"));
    expect(await finishProgramAction({}, form({ programId: program }))).toEqual({ error: "unavailable" });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "not signed in" } });
    expect(await finishProgramAction({}, form({ programId: program }))).toEqual({ error: "session" });
  });
});
