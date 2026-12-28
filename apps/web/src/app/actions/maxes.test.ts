import { beforeEach, describe, expect, it, vi } from "vitest";

type Result = { data?: unknown; error?: unknown };
type Recorded = { table: string; calls: { method: string; args: unknown[] }[] };

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  redirect: vi.fn(),
  revalidatePath: vi.fn(),
  queues: new Map<string, Result[]>(),
  recorded: [] as { table: string; calls: { method: string; args: unknown[] }[] }[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    from: (table: string) => {
      const entry: Recorded = { table, calls: [] };
      mocks.recorded.push(entry);
      const result = mocks.queues.get(table)?.shift() ?? {};
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "insert", "delete", "eq", "maybeSingle"]) {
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

import { addMaxAction, correctMaxAction, deleteMaxAction, saveEstimateAction } from "./maxes";

const ids = {
  user: "00000000-0000-4000-8000-0000000000a1",
  exercise: "00000000-0000-4000-8000-0000000000c1",
  bar: "00000000-0000-4000-8000-0000000000d1",
  max: "00000000-0000-4000-8000-0000000000e1",
};

const queue = (table: string, ...results: Result[]) => mocks.queues.set(table, results);
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const addForm = (overrides: Record<string, string> = {}) =>
  form({ exerciseId: ids.exercise, barId: ids.bar, weightValue: "140", weightUnit: "kg", measuredOn: "2026-11-04", source: "test", ...overrides });
const estimateForm = (overrides: Record<string, string> = {}) =>
  form({ exerciseId: ids.exercise, weightValue: "100", weightUnit: "kg", reps: "5", ...overrides });
const callsOn = (table: string, method: string) =>
  mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls.filter((call) => call.method === method));

const profile = { data: { timezone: "Europe/Madrid" } };
const bar20 = { data: { id: ids.bar, weight_kg: "20.000" } };

beforeEach(() => {
  mocks.queues.clear();
  mocks.recorded.length = 0;
  for (const mock of [mocks.getUser, mocks.redirect, mocks.revalidatePath]) mock.mockReset();
  mocks.getUser.mockResolvedValue({ data: { user: { id: ids.user } }, error: null });
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-04T12:00:00Z"));
});

describe("addMaxAction", () => {
  it("rejects invalid input without touching the database", async () => {
    for (const overrides of [{ weightValue: "" }, { weightValue: "0" }, { measuredOn: "2026-02-31" }, { source: "estimated" }, { exerciseId: "x" }]) {
      mocks.recorded.length = 0;
      expect(await addMaxAction({}, addForm(overrides)), JSON.stringify(overrides)).toEqual({ error: "invalid_input" });
      expect(mocks.recorded).toHaveLength(0);
    }
  });

  it("saves the maximum for the signed in person, with the bar read from the database", async () => {
    queue("profiles", profile);
    queue("bars", bar20);
    queue("one_rep_maxes", {});
    expect(await addMaxAction({}, addForm())).toEqual({ saved: true });
    const [insert] = callsOn("one_rep_maxes", "insert");
    expect(insert?.args[0]).toMatchObject({
      user_id: ids.user,
      exercise_id: ids.exercise,
      bar_id: ids.bar,
      value_kg: 140,
      entered_value: 140,
      entered_unit: "kg",
      measured_on: "2026-11-04",
      source: "test",
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/es/app/maxes");
  });

  it("never takes the owner from the form", async () => {
    queue("profiles", profile);
    queue("bars", bar20);
    await addMaxAction({}, addForm({ userId: "00000000-0000-4000-8000-0000000000ff", user_id: "00000000-0000-4000-8000-0000000000ff" }));
    expect(callsOn("one_rep_maxes", "insert")[0]?.args[0]).toMatchObject({ user_id: ids.user });
  });

  it("keeps what was typed in pounds and stores the kilograms", async () => {
    queue("profiles", profile);
    queue("bars", bar20);
    await addMaxAction({}, addForm({ weightValue: "315", weightUnit: "lb" }));
    expect(callsOn("one_rep_maxes", "insert")[0]?.args[0]).toMatchObject({ entered_value: 315, entered_unit: "lb", value_kg: 142.882 });
  });

  it("plates only adds the bar read from the database: 120 kg of plates is a max of 140 kg", async () => {
    queue("profiles", profile);
    queue("bars", bar20);
    expect(await addMaxAction({}, addForm({ weightValue: "120", weightMode: "plates" }))).toEqual({ saved: true });
    expect(callsOn("one_rep_maxes", "insert")[0]?.args[0]).toMatchObject({ value_kg: 140, entered_value: 140, entered_unit: "kg", bar_id: ids.bar });
  });

  it("plates only in pounds adds the nominal 45 lb bar and keeps the total typed", async () => {
    queue("profiles", profile);
    queue("bars", bar20);
    await addMaxAction({}, addForm({ weightValue: "270", weightUnit: "lb", weightMode: "plates" }));
    expect(callsOn("one_rep_maxes", "insert")[0]?.args[0]).toMatchObject({ entered_value: 315, entered_unit: "lb", value_kg: 142.882 });
  });

  it("a missing mode is the total on the bar, a wrong one is refused before the database", async () => {
    queue("profiles", profile);
    queue("bars", bar20);
    await addMaxAction({}, addForm({ weightValue: "100" }));
    expect(callsOn("one_rep_maxes", "insert")[0]?.args[0]).toMatchObject({ value_kg: 100 });
    for (const weightMode of ["", "per_side", "TOTAL", "plates "]) {
      mocks.recorded.length = 0;
      expect(await addMaxAction({}, addForm({ weightMode })), weightMode).toEqual({ error: "invalid_input" });
      expect(mocks.recorded).toHaveLength(0);
    }
  });

  it("plates only with zero or no plates and a bar says what to do, before the database", async () => {
    for (const weightValue of ["0", "", "-5"]) {
      mocks.recorded.length = 0;
      expect(await addMaxAction({}, addForm({ weightValue, weightMode: "plates" })), weightValue).toEqual({ error: "plates_required" });
      expect(mocks.recorded).toHaveLength(0);
    }
    expect(await addMaxAction({}, addForm({ weightValue: "0", weightMode: "plates", barId: "" }))).toEqual({ error: "invalid_input" });
    expect(await addMaxAction({}, addForm({ weightValue: "0", weightMode: "total" }))).toEqual({ error: "invalid_input" });
  });

  it("plates only that pass the 2000 kg limit with the bar are refused", async () => {
    queue("profiles", profile);
    queue("bars", bar20);
    expect(await addMaxAction({}, addForm({ weightValue: "1990", weightMode: "plates" }))).toEqual({ error: "invalid_input" });
    expect(callsOn("one_rep_maxes", "insert")).toHaveLength(0);
  });

  it("accepts a maximum without a bar", async () => {
    queue("profiles", profile);
    await addMaxAction({}, addForm({ barId: "" }));
    expect(callsOn("bars", "select")).toHaveLength(0);
    expect(callsOn("one_rep_maxes", "insert")[0]?.args[0]).toMatchObject({ bar_id: null });
  });

  it("rejects a total below the weight of the bar", async () => {
    queue("profiles", profile);
    queue("bars", bar20);
    expect(await addMaxAction({}, addForm({ weightValue: "15" }))).toEqual({ error: "weight_below_bar" });
    expect(callsOn("one_rep_maxes", "insert")).toHaveLength(0);
  });

  it("rejects a bar that the person cannot see", async () => {
    queue("profiles", profile);
    queue("bars", { data: null });
    expect(await addMaxAction({}, addForm())).toEqual({ error: "invalid_input" });
    expect(callsOn("one_rep_maxes", "insert")).toHaveLength(0);
  });

  it("rejects a date in the future for the time zone of the person", async () => {
    // At 12:00 UTC it is already the next day in Auckland, so the zone of the profile decides
    queue("profiles", profile);
    expect(await addMaxAction({}, addForm({ measuredOn: "2026-11-05" }))).toEqual({ error: "future_date" });
    queue("profiles", { data: { timezone: "Pacific/Auckland" } });
    queue("bars", bar20);
    expect(await addMaxAction({}, addForm({ measuredOn: "2026-11-05" }))).toEqual({ saved: true });
  });

  it("separates a rejection from an outage", async () => {
    queue("profiles", profile);
    queue("bars", bar20);
    queue("one_rep_maxes", { error: { code: "23514" } });
    expect(await addMaxAction({}, addForm())).toEqual({ error: "save_failed" });

    queue("profiles", profile);
    queue("bars", bar20);
    queue("one_rep_maxes", { error: { message: "fetch failed" } });
    expect(await addMaxAction({}, addForm())).toEqual({ error: "unavailable" });

    queue("profiles", { error: { message: "fetch failed" } });
    expect(await addMaxAction({}, addForm())).toEqual({ error: "unavailable" });
  });

  it("sends a signed out person to the login", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await addMaxAction({}, addForm());
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(callsOn("one_rep_maxes", "insert")).toHaveLength(0);
  });
});

describe("saveEstimateAction", () => {
  it("stores an estimate with no typed value, dated today in the time zone of the person", async () => {
    queue("profiles", profile);
    expect(await saveEstimateAction({}, estimateForm())).toEqual({ saved: true });
    expect(callsOn("one_rep_maxes", "insert")[0]?.args[0]).toMatchObject({
      user_id: ids.user,
      value_kg: 116.667,
      entered_value: null,
      entered_unit: null,
      bar_id: null,
      measured_on: "2026-11-04",
      source: "estimated",
    });
  });

  it("does not estimate from sets that are too long or too heavy to mean anything", async () => {
    for (const overrides of [{ reps: "13" }, { reps: "0" }, { reps: "" }, { weightValue: "0" }, { weightValue: "2001" }, { weightUnit: "stone" }]) {
      mocks.recorded.length = 0;
      queue("profiles", profile);
      const result = await saveEstimateAction({}, estimateForm(overrides));
      expect(result.error, JSON.stringify(overrides)).toBeDefined();
      expect(callsOn("one_rep_maxes", "insert"), JSON.stringify(overrides)).toHaveLength(0);
    }
  });

  it("converts pounds before estimating", async () => {
    queue("profiles", profile);
    await saveEstimateAction({}, estimateForm({ weightValue: "225", weightUnit: "lb", reps: "1" }));
    expect(callsOn("one_rep_maxes", "insert")[0]?.args[0]).toMatchObject({ value_kg: 102.058 });
  });
});

describe("deleteMaxAction", () => {
  it.each([{}, { confirm: "no" }])("removes nothing without the confirmation (%o)", async (extra) => {
    await deleteMaxAction(form({ maxId: ids.max, ...extra })).catch(() => undefined);
    expect(callsOn("one_rep_maxes", "delete")).toHaveLength(0);
    expect(JSON.stringify(mocks.redirect.mock.calls)).toContain("error=delete_failed");
  });

  it("removes only a row of the signed in person", async () => {
    queue("one_rep_maxes", { data: [{ id: ids.max }] });
    await deleteMaxAction(form({ maxId: ids.max, confirm: "yes" }));
    expect(callsOn("one_rep_maxes", "eq").map((call) => call.args)).toEqual([
      ["id", ids.max],
      ["user_id", ids.user],
    ]);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/es/app/maxes");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("reports when nothing was removed, for example a row of someone else", async () => {
    queue("one_rep_maxes", { data: [] });
    await deleteMaxAction(form({ maxId: ids.max, confirm: "yes" }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/maxes?error=delete_failed", locale: "es" });
  });

  it("ignores an id that is not an id", async () => {
    await deleteMaxAction(form({ maxId: "all", confirm: "yes" }));
    expect(mocks.recorded).toHaveLength(0);
  });
});

describe("correctMaxAction", () => {
  const correctForm = (overrides: Record<string, string> = {}) =>
    form({ correctsId: ids.max, barId: ids.bar, weightValue: "120", weightUnit: "kg", measuredOn: "2026-11-04", source: "test", ...overrides });
  const original = { data: { id: ids.max, exercise_id: ids.exercise } };
  /** Reads in the order of the action: profile, the corrected row, a correction of it, the bar, the insert */
  const happy = () => {
    queue("profiles", profile);
    queue("one_rep_maxes", original, { data: null }, {});
    queue("bars", bar20);
  };

  it("inserts a new row that points at the wrong one and never updates or deletes anything", async () => {
    happy();
    expect(await correctMaxAction({}, correctForm({ weightValue: "225", weightUnit: "lb" }))).toEqual({ saved: true });
    const [insert] = callsOn("one_rep_maxes", "insert");
    expect(insert?.args[0]).toMatchObject({
      user_id: ids.user,
      exercise_id: ids.exercise,
      corrects_id: ids.max,
      value_kg: 102.058,
      entered_value: 225,
      entered_unit: "lb",
      bar_id: ids.bar,
      source: "test",
    });
    expect(callsOn("one_rep_maxes", "delete")).toHaveLength(0);
    expect(mocks.recorded.flatMap((entry) => entry.calls.map((call) => call.method))).not.toContain("update");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/es/app/maxes");
  });

  it("reads the row it corrects with the owner filter, so a row of someone else is not found", async () => {
    queue("profiles", profile);
    queue("one_rep_maxes", { data: null });
    expect(await correctMaxAction({}, correctForm())).toEqual({ error: "not_found" });
    expect(callsOn("one_rep_maxes", "eq").slice(0, 2).map((call) => call.args)).toEqual([
      ["id", ids.max],
      ["user_id", ids.user],
    ]);
    expect(callsOn("one_rep_maxes", "insert")).toHaveLength(0);
  });

  it("takes the exercise from the corrected row and the owner from the session, never from the form", async () => {
    happy();
    await correctMaxAction({}, correctForm({ exerciseId: "00000000-0000-4000-8000-0000000000ff", userId: "00000000-0000-4000-8000-0000000000ff" }));
    expect(callsOn("one_rep_maxes", "insert")[0]?.args[0]).toMatchObject({ user_id: ids.user, exercise_id: ids.exercise });
  });

  it("says so when the row is already corrected, before writing", async () => {
    queue("profiles", profile);
    queue("one_rep_maxes", original, { data: { id: "00000000-0000-4000-8000-0000000000f1" } });
    expect(await correctMaxAction({}, correctForm())).toEqual({ error: "already_corrected" });
    expect(callsOn("one_rep_maxes", "insert")).toHaveLength(0);
  });

  it("maps the rules of the database to clear messages, a race included", async () => {
    happy();
    queue("one_rep_maxes", original, { data: null }, { error: { code: "23505" } });
    expect(await correctMaxAction({}, correctForm())).toEqual({ error: "already_corrected" });
    happy();
    queue("one_rep_maxes", original, { data: null }, { error: { code: "23503" } });
    expect(await correctMaxAction({}, correctForm())).toEqual({ error: "not_found" });
    happy();
    queue("one_rep_maxes", original, { data: null }, { error: { code: "23514" } });
    expect(await correctMaxAction({}, correctForm())).toEqual({ error: "out_of_range" });
    happy();
    queue("one_rep_maxes", original, { data: null }, { error: { message: "fetch failed" } });
    expect(await correctMaxAction({}, correctForm())).toEqual({ error: "unavailable" });
  });

  it("treats a failed read as an outage, never as an empty answer", async () => {
    queue("profiles", profile);
    queue("one_rep_maxes", { error: { message: "fetch failed" } });
    expect(await correctMaxAction({}, correctForm())).toEqual({ error: "unavailable" });
    queue("profiles", profile);
    queue("one_rep_maxes", original, { error: { message: "fetch failed" } });
    expect(await correctMaxAction({}, correctForm())).toEqual({ error: "unavailable" });
    queue("profiles", { error: { message: "fetch failed" } });
    expect(await correctMaxAction({}, correctForm())).toEqual({ error: "unavailable" });
  });

  it("rejects invalid input, a future date and a weight below the bar", async () => {
    expect(await correctMaxAction({}, correctForm({ correctsId: "x" }))).toEqual({ error: "invalid_input" });
    for (const overrides of [{ weightValue: "" }, { weightValue: "0" }, { weightUnit: "stone" }, { measuredOn: "2026-02-31" }, { source: "estimated" }]) {
      mocks.recorded.length = 0;
      happy();
      expect(await correctMaxAction({}, correctForm(overrides)), JSON.stringify(overrides)).toEqual({ error: "invalid_input" });
      expect(callsOn("one_rep_maxes", "insert")).toHaveLength(0);
    }
    happy();
    expect(await correctMaxAction({}, correctForm({ measuredOn: "2026-11-05" }))).toEqual({ error: "future_date" });
    happy();
    expect(await correctMaxAction({}, correctForm({ weightValue: "15" }))).toEqual({ error: "weight_below_bar" });
  });

  it("sends a signed out person to the login", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await correctMaxAction({}, correctForm());
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.recorded).toHaveLength(0);
  });
});
