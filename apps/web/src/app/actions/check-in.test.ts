import { beforeEach, describe, expect, it, vi } from "vitest";

type Result = { data?: unknown; error?: unknown };
type Recorded = { table: string; calls: { method: string; args: unknown[] }[] };

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  redirect: vi.fn(),
  revalidatePath: vi.fn(),
  queues: new Map<string, Result[]>(),
  recorded: [] as { table: string; calls: { method: string; args: unknown[] }[] }[],
  rpc: [] as { name: string; args: Record<string, unknown> }[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    rpc: (name: string, args: Record<string, unknown>) => {
      mocks.rpc.push({ name, args });
      const result = mocks.queues.get("rpc")?.shift() ?? { data: "00000000-0000-4000-8000-0000000000c1" };
      return Promise.resolve({ data: null, error: null, ...result });
    },
    from: (table: string) => {
      const entry: Recorded = { table, calls: [] };
      mocks.recorded.push(entry);
      const result = mocks.queues.get(table)?.shift() ?? {};
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "insert", "update", "delete", "eq", "in", "single", "maybeSingle"]) {
        builder[method] = (...args: unknown[]) => {
          entry.calls.push({ method, args });
          return builder;
        };
      }
      builder.then = (resolve: (value: Result) => unknown) => resolve({ data: null, error: null, ...result });
      return builder;
    },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { deleteCheckInAction, saveCheckInAction } from "./check-in";

const ids = {
  user: "00000000-0000-4000-8000-0000000000a1",
  other: "00000000-0000-4000-8000-0000000000ff",
  checkIn: "00000000-0000-4000-8000-0000000000c1",
};

const queue = (table: string, ...results: Result[]) => mocks.queues.set(table, results);
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const answers = (overrides: Record<string, string> = {}) =>
  form({ shownDay: "2026-11-05", sleepHours: "7.5", sleepQuality: "4", sessionEffort: "8", notes: "heavy legs", discomfort_knee: "3", ...overrides });
const rpcCalls = () => mocks.rpc;
const callsOn = (table: string, method: string) =>
  mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls.filter((call) => call.method === method));

const profile = { data: { timezone: "Europe/Madrid" } };

beforeEach(() => {
  mocks.queues.clear();
  mocks.recorded.length = 0;
  mocks.rpc.length = 0;
  for (const mock of [mocks.getUser, mocks.redirect, mocks.revalidatePath]) mock.mockReset();
  mocks.getUser.mockResolvedValue({ data: { user: { id: ids.user } }, error: null });
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-04T23:30:00Z"));
});

describe("saveCheckInAction", () => {
  it("saves the check-in of today in the time zone of the person with one database call", async () => {
    queue("profiles", profile);
    expect(await saveCheckInAction({}, answers())).toEqual({ saved: true });
    // 23:30 UTC is already the 5th in Madrid
    expect(rpcCalls()).toEqual([
      {
        name: "save_check_in",
        args: { p_day: "2026-11-05", p_sleep_hours: 7.5, p_sleep_quality: 4, p_session_effort: 8, p_notes: "heavy legs", p_discomforts: [{ zone: "knee", intensity: 3 }] },
      },
    ]);
    // No separate writes: the whole save is one transaction in the database
    expect(mocks.recorded.filter((entry) => entry.table !== "profiles")).toHaveLength(0);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/es/app/check-in");
  });

  it("never takes the owner or the day from the form, and the function has no argument for either", async () => {
    queue("profiles", profile);
    await saveCheckInAction({}, answers({ userId: ids.other, user_id: ids.other, p_user_id: ids.other, checkedOn: "2020-01-01", checked_on: "2020-01-01" }));
    const args = rpcCalls()[0]?.args ?? {};
    expect(args.p_day).toBe("2026-11-05");
    expect(Object.keys(args).sort()).toEqual(["p_day", "p_discomforts", "p_notes", "p_session_effort", "p_sleep_hours", "p_sleep_quality"]);
    expect(JSON.stringify(args)).not.toContain(ids.other);
  });

  it("sends the zones as a list and an empty list when there are none", async () => {
    queue("profiles", profile);
    await saveCheckInAction({}, answers({ discomfort_knee: "", discomfort_neck: "6", discomfort_wrist: "4" }));
    expect(rpcCalls()[0]?.args.p_discomforts).toEqual([
      { zone: "neck", intensity: 6 },
      { zone: "wrist", intensity: 4 },
    ]);
    queue("profiles", profile);
    await saveCheckInAction({}, answers({ discomfort_knee: "" }));
    expect(rpcCalls()[1]?.args.p_discomforts).toEqual([]);
  });

  it("does not save when the day changed between loading and sending the form", async () => {
    // The form showed the 4th and it is now the 5th in Madrid
    queue("profiles", profile);
    expect(await saveCheckInAction({}, answers({ shownDay: "2026-11-04" }))).toEqual({ error: "day_changed", day: "2026-11-05" });
    expect(rpcCalls()).toHaveLength(0);
    queue("profiles", profile);
    expect(await saveCheckInAction({}, answers({ shownDay: "" }))).toEqual({ error: "invalid_input" });
    queue("profiles", profile);
    expect(await saveCheckInAction({}, answers({ shownDay: "2026-02-31" }))).toEqual({ error: "invalid_input" });
    expect(rpcCalls()).toHaveLength(0);
  });

  it("rejects invalid answers without calling the database and says which field", async () => {
    const bad: [Record<string, string>, string, string][] = [
      [{ sleepHours: "25" }, "sleepHours", "range"],
      [{ sleepHours: "-1" }, "sleepHours", "range"],
      [{ sleepHours: "abc" }, "sleepHours", "invalid"],
      [{ sleepHours: "7.55" }, "sleepHours", "sleep_step"],
      [{ sleepQuality: "6" }, "sleepQuality", "range"],
      [{ sessionEffort: "0" }, "sessionEffort", "range"],
      [{ sessionEffort: "11" }, "sessionEffort", "range"],
      [{ discomfort_knee: "0" }, "discomforts", "range"],
      [{ discomfort_knee: "11" }, "discomforts", "range"],
      [{ notes: "a".repeat(501) }, "notes", "too_long"],
      [{ notes: "bad\u0000note" }, "notes", "control_chars"],
      [{ sleepHours: "", sleepQuality: "", sessionEffort: "", notes: "  ", discomfort_knee: "" }, "form", "empty"],
    ];
    for (const [overrides, field, reason] of bad) {
      mocks.recorded.length = 0;
      queue("profiles", profile);
      const result = await saveCheckInAction({}, answers(overrides));
      expect(result, JSON.stringify(overrides)).toEqual({ error: "invalid_input", fieldErrors: { [field]: reason } });
      expect(rpcCalls(), JSON.stringify(overrides)).toHaveLength(0);
    }
  });

  it("does not log or return the answers when something fails", async () => {
    const spies = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
    queue("profiles", profile);
    queue("rpc", { error: { code: "23514", message: "row has sleep_hours 7.5 and notes heavy legs" } });
    const result = await saveCheckInAction({}, answers());
    expect(result).toEqual({ error: "save_failed" });
    expect(JSON.stringify(result)).not.toContain("heavy legs");
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("separates a rejection from an outage", async () => {
    queue("profiles", profile);
    queue("rpc", { error: { code: "42501" } });
    expect(await saveCheckInAction({}, answers())).toEqual({ error: "save_failed" });

    queue("profiles", profile);
    queue("rpc", { error: { message: "fetch failed" } });
    expect(await saveCheckInAction({}, answers())).toEqual({ error: "unavailable" });

    queue("profiles", profile);
    queue("rpc", { error: { code: "503" } });
    expect(await saveCheckInAction({}, answers())).toEqual({ error: "unavailable" });

    queue("profiles", { error: { message: "fetch failed" } });
    expect(await saveCheckInAction({}, answers())).toEqual({ error: "unavailable" });
  });

  it("does not say it saved when the function does not return an id", async () => {
    queue("profiles", profile);
    queue("rpc", { data: null });
    expect(await saveCheckInAction({}, answers())).toEqual({ error: "save_failed" });
  });

  it("sends a signed out person to the login", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await saveCheckInAction({}, answers());
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.recorded).toHaveLength(0);
    expect(rpcCalls()).toHaveLength(0);
  });
});

describe("deleteCheckInAction", () => {
  it("removes only a row of the signed in person", async () => {
    queue("daily_check_ins", { data: [{ id: ids.checkIn }] });
    await deleteCheckInAction(form({ checkInId: ids.checkIn }));
    const eqs = callsOn("daily_check_ins", "eq").map((call) => call.args);
    expect(eqs).toContainEqual(["user_id", ids.user]);
    expect(eqs).toContainEqual(["id", ids.checkIn]);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/es/app/check-in");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("reports when no row matched, for example one of someone else", async () => {
    queue("daily_check_ins", { data: [] });
    await deleteCheckInAction(form({ checkInId: ids.checkIn }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/check-in?error=delete_failed", locale: "es" });
  });

  it("ignores an id that is not a UUID", async () => {
    await deleteCheckInAction(form({ checkInId: "1 OR 1=1" }));
    expect(mocks.recorded).toHaveLength(0);
  });
});
