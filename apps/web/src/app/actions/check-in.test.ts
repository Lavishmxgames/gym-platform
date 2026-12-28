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
      for (const method of ["select", "insert", "update", "delete", "eq", "in", "not", "limit", "single", "maybeSingle"]) {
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

import { deleteCheckInAction, saveCheckInAction, saveWeeklyWeightAction } from "./check-in";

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
  form({ checkedOn: "2026-11-05", sleepHours: "7.5", sleepQuality: "4", sessionEffort: "8", digestiveTolerance: "3", notes: "heavy legs", discomfort_knee: "3", ...overrides });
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
        args: {
          p_day: "2026-11-05",
          p_sleep_hours: 7.5,
          p_sleep_quality: 4,
          p_session_effort: 8,
          p_notes: "heavy legs",
          p_discomforts: [{ zone: "knee", intensity: 3 }],
          p_digestive_tolerance: 3,
        },
      },
    ]);
    // No separate writes: the whole save is one transaction in the database
    expect(mocks.recorded.filter((entry) => entry.table !== "profiles")).toHaveLength(0);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/es/app/check-in");
  });

  it("never takes the owner from the form, and the function has no argument for it", async () => {
    queue("profiles", profile);
    await saveCheckInAction({}, answers({ userId: ids.other, user_id: ids.other, p_user_id: ids.other, checked_on: "2020-01-01" }));
    const args = rpcCalls()[0]?.args ?? {};
    expect(args.p_day).toBe("2026-11-05");
    expect(Object.keys(args).sort()).toEqual(["p_day", "p_digestive_tolerance", "p_discomforts", "p_notes", "p_session_effort", "p_sleep_hours", "p_sleep_quality"]);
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

  it("saves a day that was missed, the chosen one, as long as it is inside the window (issue 82)", async () => {
    // Today is the 5th in Madrid: 14 days back is 22 October (allowed), 21 October is 15 days back (refused)
    for (const [day, saved] of [["2026-11-05", true], ["2026-10-22", true], ["2026-10-21", false], ["2026-11-06", false]] as const) {
      mocks.rpc.length = 0;
      queue("profiles", profile);
      const result = await saveCheckInAction({}, answers({ checkedOn: day }));
      if (saved) {
        expect(result, day).toEqual({ saved: true });
        expect(rpcCalls()[0]?.args.p_day, day).toBe(day);
      } else {
        expect(result, day).toEqual({ error: "invalid_input", fieldErrors: { checkedOn: day > "2026-11-05" ? "day_future" : "day_too_old" } });
        expect(rpcCalls(), day).toHaveLength(0);
      }
    }
  });

  it("uses the time zone of the profile for the window, at the edge of the day", async () => {
    // 23:30 UTC on the 4th: it is still the 4th in Los Angeles and already the 5th in Madrid
    queue("profiles", { data: { timezone: "America/Los_Angeles" } });
    expect(await saveCheckInAction({}, answers({ checkedOn: "2026-11-05" }))).toEqual({ error: "invalid_input", fieldErrors: { checkedOn: "day_future" } });
    queue("profiles", { data: { timezone: "America/Los_Angeles" } });
    expect(await saveCheckInAction({}, answers({ checkedOn: "2026-11-04" }))).toEqual({ saved: true });
    queue("profiles", { data: { timezone: "America/Los_Angeles" } });
    expect(await saveCheckInAction({}, answers({ checkedOn: "2026-10-21" }))).toEqual({ saved: true });
    queue("profiles", { data: { timezone: "America/Los_Angeles" } });
    expect(await saveCheckInAction({}, answers({ checkedOn: "2026-10-20" }))).toEqual({ error: "invalid_input", fieldErrors: { checkedOn: "day_too_old" } });
  });

  it("falls back to UTC when the profile has no valid time zone", async () => {
    queue("profiles", { data: { timezone: "Not/AZone" } });
    expect(await saveCheckInAction({}, answers({ checkedOn: "2026-11-05" }))).toEqual({ error: "invalid_input", fieldErrors: { checkedOn: "day_future" } });
    queue("profiles", { data: null });
    expect(await saveCheckInAction({}, answers({ checkedOn: "2026-11-04" }))).toEqual({ saved: true });
  });

  it("rejects a day that is missing, empty or not a calendar day, without calling the database", async () => {
    for (const day of ["", "2026-02-31", "yesterday", "2026-11-5"]) {
      queue("profiles", profile);
      expect(await saveCheckInAction({}, answers({ checkedOn: day })), day).toEqual({ error: "invalid_input", fieldErrors: { checkedOn: "invalid" } });
    }
    const data = answers();
    data.delete("checkedOn");
    queue("profiles", profile);
    expect(await saveCheckInAction({}, data)).toEqual({ error: "invalid_input", fieldErrors: { checkedOn: "invalid" } });
    expect(rpcCalls()).toHaveLength(0);
  });

  it("sends the digestive tolerance, or null when it is empty, and edits the same day by calling the same function", async () => {
    queue("profiles", profile);
    await saveCheckInAction({}, answers({ digestiveTolerance: "" }));
    expect(rpcCalls()[0]?.args.p_digestive_tolerance).toBeNull();
    queue("profiles", profile);
    await saveCheckInAction({}, answers({ digestiveTolerance: "5" }));
    expect(rpcCalls()[1]?.args.p_digestive_tolerance).toBe(5);
    // Both calls go to save_check_in with the same day: the function upserts, the app never inserts a second row
    expect(rpcCalls().map((call) => [call.name, call.args.p_day])).toEqual([["save_check_in", "2026-11-05"], ["save_check_in", "2026-11-05"]]);
    expect(mocks.recorded.filter((entry) => entry.table !== "profiles")).toHaveLength(0);
  });

  it("accepts a check-in that only has the digestive tolerance", async () => {
    queue("profiles", profile);
    const only = { sleepHours: "", sleepQuality: "", sessionEffort: "", notes: "", discomfort_knee: "", digestiveTolerance: "4" };
    expect(await saveCheckInAction({}, answers(only))).toEqual({ saved: true });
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
      [{ digestiveTolerance: "0" }, "digestiveTolerance", "range"],
      [{ digestiveTolerance: "6" }, "digestiveTolerance", "range"],
      [{ digestiveTolerance: "2.5" }, "digestiveTolerance", "invalid"],
      [{ digestiveTolerance: "abc" }, "digestiveTolerance", "invalid"],
      [{ discomfort_knee: "0" }, "discomforts", "range"],
      [{ discomfort_knee: "11" }, "discomforts", "range"],
      [{ notes: "a".repeat(501) }, "notes", "too_long"],
      [{ notes: "bad\u0000note" }, "notes", "control_chars"],
      [{ sleepHours: "", sleepQuality: "", sessionEffort: "", digestiveTolerance: "", notes: "  ", discomfort_knee: "" }, "form", "empty"],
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

describe("saveWeeklyWeightAction", () => {
  const weight = (values: Record<string, string> = {}) => form({ weightValue: "72.4", weightUnit: "kg", ...values });
  const written = (method: "insert" | "update") => callsOn("body_metrics", method).map((call) => call.args[0]);

  it("inserts the weight of today in kg, for the signed in person, as a manual entry", async () => {
    queue("profiles", profile);
    queue("body_metrics", { data: null }, {});
    expect(await saveWeeklyWeightAction({}, weight())).toEqual({ saved: true });
    // 23:30 UTC is already the 5th in Madrid
    expect(written("insert")).toEqual([{ user_id: ids.user, measured_on: "2026-11-05", weight_kg: 72.4, source: "manual" }]);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/es/app/check-in");
  });

  it("stores kg whatever unit was typed: 160 lb is 72.575 kg", async () => {
    queue("profiles", profile);
    queue("body_metrics", { data: null }, {});
    await saveWeeklyWeightAction({}, weight({ weightValue: "160", weightUnit: "lb" }));
    expect(written("insert")).toEqual([expect.objectContaining({ weight_kg: 72.575 })]);
  });

  it("replaces the manual weight of the same day instead of adding a second one", async () => {
    queue("profiles", profile);
    queue("body_metrics", { data: { id: ids.checkIn, measured_on: "2026-11-05", weight_kg: "71.000" } }, {});
    expect(await saveWeeklyWeightAction({}, weight({ weightValue: "72" }))).toEqual({ saved: true });
    expect(written("insert")).toEqual([]);
    expect(written("update")).toEqual([{ weight_kg: 72 }]);
    expect(callsOn("body_metrics", "eq").map((call) => call.args)).toContainEqual(["user_id", ids.user]);
  });

  it("rejects absurd values and bad input without touching the database (kg and lb)", async () => {
    for (const [values, error] of [
      [{ weightValue: "19.9" }, "out_of_range"],
      [{ weightValue: "500.1" }, "out_of_range"],
      [{ weightValue: "40", weightUnit: "lb" }, "out_of_range"],
      [{ weightValue: "1200", weightUnit: "lb" }, "out_of_range"],
      [{ weightValue: "0" }, "invalid_input"],
      [{ weightValue: "-70" }, "invalid_input"],
      [{ weightValue: "abc" }, "invalid_input"],
      [{ weightValue: "" }, "invalid_input"],
      [{ weightValue: "Infinity" }, "invalid_input"],
      [{ weightUnit: "stone" }, "invalid_input"],
    ] as const) {
      mocks.recorded.length = 0;
      expect(await saveWeeklyWeightAction({}, weight(values)), JSON.stringify(values)).toEqual({ error });
      expect(mocks.recorded, JSON.stringify(values)).toHaveLength(0);
    }
  });

  it("accepts the edges, 20 and 500 kg", async () => {
    for (const value of ["20", "500"]) {
      queue("profiles", profile);
      queue("body_metrics", { data: null }, {});
      expect(await saveWeeklyWeightAction({}, weight({ weightValue: value })), value).toEqual({ saved: true });
    }
  });

  it("never takes the owner or the day from the form", async () => {
    queue("profiles", profile);
    queue("body_metrics", { data: null }, {});
    await saveWeeklyWeightAction({}, weight({ userId: ids.other, user_id: ids.other, measuredOn: "2020-01-01", measured_on: "2020-01-01", source: "apple_health" }));
    expect(written("insert")).toEqual([{ user_id: ids.user, measured_on: "2026-11-05", weight_kg: 72.4, source: "manual" }]);
  });

  it("separates a rejection from an outage and does not log the weight", async () => {
    const spies = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
    queue("profiles", profile);
    queue("body_metrics", { data: null }, { error: { code: "23514", message: "weight 72.4" } });
    expect(await saveWeeklyWeightAction({}, weight())).toEqual({ error: "out_of_range" });
    queue("profiles", profile);
    queue("body_metrics", { data: null }, { error: { code: "42501", message: "weight 72.4" } });
    expect(await saveWeeklyWeightAction({}, weight())).toEqual({ error: "save_failed" });
    queue("profiles", profile);
    queue("body_metrics", { data: null }, { error: { message: "fetch failed" } });
    expect(await saveWeeklyWeightAction({}, weight())).toEqual({ error: "unavailable" });
    queue("profiles", profile);
    queue("body_metrics", { error: { message: "fetch failed" } });
    expect(await saveWeeklyWeightAction({}, weight())).toEqual({ error: "unavailable" });
    queue("profiles", { error: { message: "fetch failed" } });
    expect(await saveWeeklyWeightAction({}, weight())).toEqual({ error: "unavailable" });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("sends a signed out person to the login", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await saveWeeklyWeightAction({}, weight());
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.recorded).toHaveLength(0);
  });
});

describe("deleteCheckInAction", () => {
  it.each([{}, { confirm: "no" }])("removes nothing without the confirmation (%o)", async (extra) => {
    await deleteCheckInAction(form({ checkInId: ids.checkIn, ...extra })).catch(() => undefined);
    expect(callsOn("daily_check_ins", "delete")).toHaveLength(0);
    expect(JSON.stringify(mocks.redirect.mock.calls)).toContain("error=delete_failed");
  });

  it("removes only a row of the signed in person", async () => {
    queue("daily_check_ins", { data: [{ id: ids.checkIn }] });
    await deleteCheckInAction(form({ checkInId: ids.checkIn, confirm: "yes" }));
    const eqs = callsOn("daily_check_ins", "eq").map((call) => call.args);
    expect(eqs).toContainEqual(["user_id", ids.user]);
    expect(eqs).toContainEqual(["id", ids.checkIn]);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/es/app/check-in");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("reports when no row matched, for example one of someone else", async () => {
    queue("daily_check_ins", { data: [] });
    await deleteCheckInAction(form({ checkInId: ids.checkIn, confirm: "yes" }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/check-in?error=delete_failed", locale: "es" });
  });

  it("ignores an id that is not a UUID", async () => {
    await deleteCheckInAction(form({ checkInId: "1 OR 1=1", confirm: "yes" }));
    expect(mocks.recorded).toHaveLength(0);
  });
});
