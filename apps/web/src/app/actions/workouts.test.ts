import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Result = { data?: unknown; error?: unknown; count?: number | null };
type Recorded = { table: string; calls: { method: string; args: unknown[] }[] };

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  redirect: vi.fn(),
  revalidatePath: vi.fn(),
  rpc: vi.fn(),
  queues: new Map<string, Result[]>(),
  recorded: [] as { table: string; calls: { method: string; args: unknown[] }[] }[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    rpc: mocks.rpc,
    from: (table: string) => {
      const entry: Recorded = { table, calls: [] };
      mocks.recorded.push(entry);
      const result = mocks.queues.get(table)?.shift() ?? {};
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "insert", "update", "delete", "eq", "is", "order", "limit", "single", "maybeSingle"]) {
        builder[method] = (...args: unknown[]) => {
          entry.calls.push({ method, args });
          return builder;
        };
      }
      builder.then = (resolve: (value: Result) => unknown) => resolve({ data: null, error: null, count: null, ...result });
      return builder;
    },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { addSetAction, deleteSetAction, discardWorkoutAction, finishWorkoutAction, startPlannedWorkoutAction, startWorkoutAction } from "./workouts";

const ids = {
  user: "00000000-0000-4000-8000-0000000000a1",
  log: "00000000-0000-4000-8000-0000000000b1",
  exercise: "00000000-0000-4000-8000-0000000000c1",
  bar: "00000000-0000-4000-8000-0000000000d1",
  set: "00000000-0000-4000-8000-0000000000e1",
};

const queue = (table: string, ...results: Result[]) => mocks.queues.set(table, results);
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const setForm = (overrides: Record<string, string> = {}) =>
  form({ workoutLogId: ids.log, exerciseId: ids.exercise, barId: ids.bar, reps: "5", weightValue: "100", weightUnit: "kg", rpe: "8", ...overrides });
const callsOn = (table: string, method: string) =>
  mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls.filter((call) => call.method === method));

const openWorkout = { data: { id: ids.log, ended_at: null } };
const bar20 = { data: { id: ids.bar, weight_kg: "20.000" } };

/** Queues the reads that come before the insert of a set: the workout, the bar and the largest set number. */
function readyToAdd(lastSetNumbers: number[] = []) {
  queue("workout_logs", openWorkout);
  queue("bars", bar20);
  return lastSetNumbers.map((n) => ({ set_number: n }));
}

beforeEach(() => {
  mocks.queues.clear();
  mocks.recorded.length = 0;
  for (const mock of [mocks.getUser, mocks.redirect, mocks.revalidatePath, mocks.rpc]) mock.mockReset();
  mocks.getUser.mockResolvedValue({ data: { user: { id: ids.user } }, error: null });
});

describe("addSetAction", () => {
  it("rejects invalid input without touching the database", async () => {
    const file = new FormData();
    for (const [key, value] of Object.entries({ workoutLogId: ids.log, exerciseId: ids.exercise, reps: "5", weightValue: "100", weightUnit: "kg" })) {
      file.set(key, value);
    }
    file.set("barId", new File(["x"], "bar.txt"));

    for (const bad of [
      { reps: "" },
      { reps: "abc" },
      { reps: "0" },
      { reps: "5.5" },
      { weightValue: "" },
      { weightValue: "-10" },
      { weightValue: "5000" },
      { weightUnit: "st" },
      { rpe: "11" },
      { rpe: "7.3" },
      { exerciseId: "not-a-uuid" },
      { workoutLogId: "x' OR '1'='1" },
      { barId: "../bar" },
    ]) {
      expect(await addSetAction({}, setForm(bad)), JSON.stringify(bad)).toEqual({ error: "invalid_input" });
    }
    // A file in the place of the bar is not "no bar", it is invalid
    expect(await addSetAction({}, file)).toEqual({ error: "invalid_input" });
    expect(mocks.recorded).toHaveLength(0);
  });

  it("sends the person to login when there is no valid session", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { message: "expired" } });
    await addSetAction({}, setForm());
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.recorded).toHaveLength(0);
  });

  it("stores the set with the bar weight read from the database", async () => {
    queue("set_logs", { data: readyToAdd([2]) }, {});
    expect(await addSetAction({}, setForm())).toEqual({ saved: true });

    const [insert] = callsOn("set_logs", "insert");
    expect(insert?.args[0]).toEqual({
      workout_log_id: ids.log,
      exercise_id: ids.exercise,
      set_number: 3,
      reps: 5,
      load_kg: 100,
      bar_id: ids.bar,
      bar_kg: 20,
      entered_value: 100,
      entered_unit: "kg",
      rpe: 8,
      completed: true,
      measure: "reps",
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith(`/es/app/log/${ids.log}`);
  });

  it("numbers the next set after the largest one, so removing a set in the middle never repeats a number", async () => {
    // Sets 1 and 3 are left after removing set 2. Counting would give 3 again, the largest plus one gives 4
    queue("set_logs", { data: readyToAdd([3]) }, {});
    await addSetAction({}, setForm());
    expect((callsOn("set_logs", "insert")[0]?.args[0] as { set_number: number }).set_number).toBe(4);
  });

  it("starts at one for the first set of an exercise", async () => {
    queue("set_logs", { data: readyToAdd([]) }, {});
    await addSetAction({}, setForm());
    expect((callsOn("set_logs", "insert")[0]?.args[0] as { set_number: number }).set_number).toBe(1);
  });

  it("asks only for the sets of this exercise in this workout, largest first", async () => {
    queue("set_logs", { data: readyToAdd([1]) }, {});
    await addSetAction({}, setForm());
    const calls = mocks.recorded.find((entry) => entry.table === "set_logs")?.calls ?? [];
    expect(calls.filter((call) => call.method === "eq").map((call) => call.args)).toEqual([
      ["workout_log_id", ids.log],
      ["exercise_id", ids.exercise],
    ]);
    expect(calls.find((call) => call.method === "order")?.args).toEqual(["set_number", { ascending: false }]);
  });

  it("tries again once when two sets picked the same number at the same moment", async () => {
    queue("workout_logs", openWorkout);
    queue("bars", bar20);
    queue(
      "set_logs",
      { data: [{ set_number: 1 }] },
      { error: { code: "23505" } },
      { data: [{ set_number: 2 }] },
      {},
    );
    expect(await addSetAction({}, setForm())).toEqual({ saved: true });
    const inserts = callsOn("set_logs", "insert").map((call) => (call.args[0] as { set_number: number }).set_number);
    expect(inserts).toEqual([2, 3]);
  });

  it("gives up after the second repeated number", async () => {
    queue("workout_logs", openWorkout);
    queue("bars", bar20);
    queue("set_logs", { data: [] }, { error: { code: "23505" } }, { data: [] }, { error: { code: "23505" } });
    expect(await addSetAction({}, setForm())).toEqual({ error: "save_failed" });
    expect(callsOn("set_logs", "insert")).toHaveLength(2);
  });

  it("only accepts a workout of the own person that is still open", async () => {
    queue("workout_logs", { data: null });
    expect(await addSetAction({}, setForm())).toEqual({ error: "invalid_input" });
    expect(callsOn("set_logs", "insert")).toHaveLength(0);
    expect(callsOn("workout_logs", "eq").map((call) => call.args)).toContainEqual(["user_id", ids.user]);

    queue("workout_logs", { data: { id: ids.log, ended_at: "2026-11-04T10:00:00Z" } });
    expect(await addSetAction({}, setForm())).toEqual({ error: "workout_finished" });
    expect(callsOn("set_logs", "insert")).toHaveLength(0);
  });

  it("maps the refusal of the database for a workout finished in between to the safe message, never the text of the database", async () => {
    queue("workout_logs", openWorkout);
    queue("bars", bar20);
    queue("set_logs", { data: [] }, { error: { code: "55000", message: "set_of_finished_workout: a set cannot be added to a finished workout", details: "secret detail", hint: "secret hint" } });
    const state = await addSetAction({}, setForm());
    expect(state).toEqual({ error: "workout_finished" });
    // It is not retried and nothing is revalidated
    expect(callsOn("set_logs", "insert")).toHaveLength(1);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    expect(JSON.stringify(state)).not.toMatch(/secret|set_of_finished/);
  });

  it("answers rate_limited when the database refuses a write that is too fast, and shows nothing of the refusal", async () => {
    queue("workout_logs", openWorkout);
    queue("bars", bar20);
    queue("set_logs", { data: [] }, { error: { code: "GY429", message: "write_rate_limited: too many writes, try again in a few minutes", details: "secret detail" } });
    const state = await addSetAction({}, setForm());
    expect(state).toEqual({ error: "rate_limited" });
    expect(JSON.stringify(state)).not.toMatch(/secret|write_rate_limited|GY429/);
    // The same code is not retried and nothing is revalidated
    expect(callsOn("set_logs", "insert")).toHaveLength(1);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("keeps another failure as a generic error, not as a finished workout", async () => {
    queue("workout_logs", openWorkout);
    queue("bars", bar20);
    queue("set_logs", { data: [] }, { error: { code: "23514", message: "set_of_other: something else" } });
    expect(await addSetAction({}, setForm())).toEqual({ error: "save_failed" });
  });

  it("does not read the prefix on another code, and another 55000 is not a finished workout", async () => {
    queue("workout_logs", openWorkout);
    queue("bars", bar20);
    queue("set_logs", { data: [] }, { error: { code: "23514", message: "set_of_finished_workout: wrong code" } });
    expect(await addSetAction({}, setForm())).toEqual({ error: "save_failed" });
    queue("workout_logs", openWorkout);
    queue("bars", bar20);
    queue("set_logs", { data: [] }, { error: { code: "55000", message: "some other object is not in the prerequisite state" } });
    const state = await addSetAction({}, setForm());
    expect(state.error).not.toBe("workout_finished");
    expect(state).toEqual({ error: "unavailable" });
  });

  it("ignores a bar weight that the browser sends, the database value wins", async () => {
    queue("set_logs", { data: readyToAdd([]) }, {});
    await addSetAction({}, setForm({ barKg: "0", bar_kg: "0", weightBar: "0" }));
    expect((callsOn("set_logs", "insert")[0]?.args[0] as { bar_kg: number }).bar_kg).toBe(20);
  });

  it("never sends the owner of the set", async () => {
    queue("set_logs", { data: readyToAdd([]) }, {});
    await addSetAction({}, setForm({ user_id: "someone-else", userId: "someone-else" }));
    expect(callsOn("set_logs", "insert")[0]?.args[0]).not.toHaveProperty("user_id");
  });

  it("keeps pounds as typed and stores the kilograms", async () => {
    queue("set_logs", { data: readyToAdd([]) }, {});
    await addSetAction({}, setForm({ weightValue: "135", weightUnit: "lb" }));
    expect(callsOn("set_logs", "insert")[0]?.args[0]).toMatchObject({ load_kg: 61.235, entered_value: 135, entered_unit: "lb" });
  });

  it("plates only adds the bar read from the database: 80 kg of plates stores 100 kg", async () => {
    queue("set_logs", { data: readyToAdd([]) }, {});
    expect(await addSetAction({}, setForm({ weightValue: "80", weightMode: "plates" }))).toEqual({ saved: true });
    expect(callsOn("set_logs", "insert")[0]?.args[0]).toMatchObject({ load_kg: 100, bar_kg: 20, entered_value: 100, entered_unit: "kg" });
  });

  it("plates only in pounds stores the nominal 45 lb bar as its exact kilograms and the total typed", async () => {
    queue("set_logs", { data: readyToAdd([]) }, {});
    await addSetAction({}, setForm({ weightValue: "90", weightUnit: "lb", weightMode: "plates" }));
    expect(callsOn("set_logs", "insert")[0]?.args[0]).toMatchObject({ load_kg: 61.235, bar_kg: 20.412, entered_value: 135, entered_unit: "lb" });
  });

  it("a total in pounds on the standard bar stores the nominal bar too, and never rewrites it", async () => {
    queue("set_logs", { data: readyToAdd([]) }, {});
    await addSetAction({}, setForm({ weightValue: "135", weightUnit: "lb", weightMode: "total" }));
    expect(callsOn("set_logs", "insert")[0]?.args[0]).toMatchObject({ load_kg: 61.235, bar_kg: 20.412, entered_value: 135 });
  });

  it("a wrong mode is refused before the database, a missing one means the total", async () => {
    for (const weightMode of ["", "per_side", "Plates"]) {
      mocks.recorded.length = 0;
      expect(await addSetAction({}, setForm({ weightMode })), weightMode).toEqual({ error: "invalid_input" });
      expect(mocks.recorded).toHaveLength(0);
    }
    queue("set_logs", { data: readyToAdd([]) }, {});
    await addSetAction({}, setForm({ weightValue: "100" }));
    expect(callsOn("set_logs", "insert")[0]?.args[0]).toMatchObject({ load_kg: 100 });
  });

  it("plates only with zero or no plates and a bar says what to do, and writes nothing", async () => {
    expect(await addSetAction({}, setForm({ weightValue: "0", weightMode: "plates" }))).toEqual({ error: "plates_required" });
    expect(await addSetAction({}, setForm({ weightValue: "", weightMode: "plates" }))).toEqual({ error: "plates_required" });
    expect(await addSetAction({}, setForm({ weightValue: "0", weightMode: "plates", barId: "" }))).toEqual({ error: "invalid_input" });
    expect(callsOn("set_logs", "insert")).toHaveLength(0);
  });

  it("plates so small that the total equals the bar is refused, not stored as a bare bar", async () => {
    queue("set_logs", { data: readyToAdd([]) }, {});
    expect(await addSetAction({}, setForm({ weightValue: "0.0001", weightMode: "plates" }))).toEqual({ error: "plates_required" });
    expect(callsOn("set_logs", "insert")).toHaveLength(0);
  });

  it("stores a set without a bar and without looking one up", async () => {
    queue("workout_logs", openWorkout);
    queue("set_logs", { data: [] }, {});
    await addSetAction({}, setForm({ barId: "", weightValue: "24" }));
    expect(callsOn("bars", "select")).toHaveLength(0);
    expect(callsOn("set_logs", "insert")[0]?.args[0]).toMatchObject({ bar_id: null, bar_kg: 0, load_kg: 24 });
  });

  it("treats a bar that cannot be seen as invalid", async () => {
    queue("workout_logs", openWorkout);
    queue("bars", { data: null });
    expect(await addSetAction({}, setForm())).toEqual({ error: "invalid_input" });
    expect(callsOn("set_logs", "insert")).toHaveLength(0);
  });

  it("rejects a total lighter than the bar and stores nothing", async () => {
    queue("set_logs", { data: readyToAdd([]) });
    expect(await addSetAction({}, setForm({ weightValue: "15" }))).toEqual({ error: "weight_below_bar" });
    expect(callsOn("set_logs", "insert")).toHaveLength(0);
  });

  it("rejects a weight so small that it would be stored as zero", async () => {
    queue("workout_logs", openWorkout);
    queue("set_logs", { data: [] });
    expect(await addSetAction({}, setForm({ barId: "", weightValue: "0.0001" }))).toEqual({ error: "invalid_input" });
    expect(callsOn("set_logs", "insert")).toHaveLength(0);
  });

  it("tells a rejected write from an outage, at every step", async () => {
    queue("set_logs", { data: readyToAdd([]) }, { error: { code: "42501" } });
    expect(await addSetAction({}, setForm())).toEqual({ error: "save_failed" });

    queue("set_logs", { data: readyToAdd([]) }, { error: { code: "57P01" } });
    expect(await addSetAction({}, setForm())).toEqual({ error: "unavailable" });

    queue("set_logs", { data: readyToAdd([]) }, { error: { message: "fetch failed" } });
    expect(await addSetAction({}, setForm())).toEqual({ error: "unavailable" });

    // The workout cannot be read: an outage, not a missing workout
    queue("workout_logs", { error: { code: "57P01" } });
    expect(await addSetAction({}, setForm())).toEqual({ error: "unavailable" });
  });
});

describe("startWorkoutAction", () => {
  it("opens a new workout for today in the time zone of the person", async () => {
    queue("workout_logs", { data: [] }, { data: { id: ids.log } });
    queue("profiles", { data: { timezone: "Pacific/Auckland" } });
    await startWorkoutAction();

    const [insert] = callsOn("workout_logs", "insert");
    const row = insert?.args[0] as { user_id: string; performed_on: string; started_at: string };
    expect(row.user_id).toBe(ids.user);
    expect(row.performed_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(Date.parse(row.started_at))).toBe(false);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}`, locale: "es" });
  });

  it("resumes a workout of today that is still open instead of creating another", async () => {
    queue("workout_logs", { data: [{ id: ids.log, performed_on: new Date().toISOString().slice(0, 10) }] });
    queue("profiles", { data: { timezone: "UTC" } });
    await startWorkoutAction();
    expect(callsOn("workout_logs", "insert")).toHaveLength(0);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}`, locale: "es" });
  });

  it("says so when the open workout it resumes has another day than today, or today cannot be told (issue 325)", async () => {
    for (const profile of [{ data: { timezone: "UTC" } }, { error: { code: "57P01" } }]) {
      mocks.redirect.mockClear();
      queue("workout_logs", { data: [{ id: ids.log, performed_on: "2020-01-01" }] });
      queue("profiles", profile);
      await startWorkoutAction();
      expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?notice=resumed_other_day`, locale: "es" });
    }
    expect(callsOn("workout_logs", "insert")).toHaveLength(0);
  });

  it("says so too when two taps raced and the open one has another day (issue 325)", async () => {
    queue("workout_logs", { data: [] }, { error: { code: "23505" } }, { data: [{ id: ids.log, performed_on: "2020-01-01" }] });
    queue("profiles", { data: { timezone: "UTC" } });
    await startWorkoutAction();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?notice=resumed_other_day`, locale: "es" });
  });

  it("looks for open workouts of the own person only", async () => {
    queue("workout_logs", { data: [] }, { data: { id: ids.log } });
    queue("profiles", { data: { timezone: "UTC" } });
    await startWorkoutAction();
    const open = mocks.recorded.find((entry) => entry.table === "workout_logs")?.calls ?? [];
    expect(open.find((call) => call.method === "eq")?.args).toEqual(["user_id", ids.user]);
    expect(open.find((call) => call.method === "is")?.args).toEqual(["ended_at", null]);
  });

  it("falls back to UTC when the stored time zone is not valid", async () => {
    queue("workout_logs", { data: [] }, { data: { id: ids.log } });
    queue("profiles", { data: { timezone: "Mars/Olympus" } });
    await startWorkoutAction();
    expect(callsOn("workout_logs", "insert")).toHaveLength(1);
  });

  it("stops when the profile cannot be read, instead of guessing the day", async () => {
    queue("workout_logs", { data: [] });
    queue("profiles", { error: { code: "57P01" } });
    await startWorkoutAction();
    expect(callsOn("workout_logs", "insert")).toHaveLength(0);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/log?error=start_failed", locale: "es" });
  });

  it("goes back to the list with an error when it cannot start", async () => {
    queue("workout_logs", { data: [] }, { error: { code: "42501" } });
    queue("profiles", { data: { timezone: "UTC" } });
    await startWorkoutAction();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/log?error=start_failed", locale: "es" });
  });

  it("continues with the open workout when two taps raced and the database refused the second", async () => {
    queue("workout_logs", { data: [] }, { error: { code: "23505" } }, { data: [{ id: ids.log, workout_id: null, performed_on: new Date().toISOString().slice(0, 10) }] });
    queue("profiles", { data: { timezone: "UTC" } });
    await startWorkoutAction();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}`, locale: "es" });
  });

  it("sends the person to login without a session", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await startWorkoutAction();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(callsOn("workout_logs", "insert")).toHaveLength(0);
  });
});

describe("deleteSetAction", () => {
  it.each([{}, { confirm: "no" }])("removes nothing without the confirmation (%o)", async (extra) => {
    await deleteSetAction(form({ setId: ids.set, workoutLogId: ids.log, ...extra })).catch(() => undefined);
    expect(callsOn("set_logs", "delete")).toHaveLength(0);
    expect(JSON.stringify(mocks.redirect.mock.calls)).toContain("error=delete_failed");
  });

  it("ignores ids that are not UUIDs", async () => {
    await deleteSetAction(form({ setId: "1 OR 1=1", workoutLogId: ids.log, confirm: "yes" }));
    await deleteSetAction(form({ setId: ids.set, workoutLogId: "nope", confirm: "yes" }));
    expect(mocks.recorded).toHaveLength(0);
  });

  it("removes only the set that was asked for and refreshes the screen", async () => {
    queue("set_logs", { data: [{ id: ids.set }] });
    await deleteSetAction(form({ setId: ids.set, workoutLogId: ids.log, confirm: "yes" }));
    expect(callsOn("set_logs", "delete")).toHaveLength(1);
    expect(callsOn("set_logs", "eq")[0]?.args).toEqual(["id", ids.set]);
    expect(mocks.revalidatePath).toHaveBeenCalledWith(`/es/app/log/${ids.log}`);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("says so when nothing was removed, for example a set of someone else", async () => {
    queue("set_logs", { data: [] });
    await deleteSetAction(form({ setId: ids.set, workoutLogId: ids.log, confirm: "yes" }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=delete_failed`, locale: "es" });
  });

  it("says so when the database fails", async () => {
    queue("set_logs", { error: { code: "57P01" } });
    await deleteSetAction(form({ setId: ids.set, workoutLogId: ids.log, confirm: "yes" }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=delete_failed`, locale: "es" });
  });

  it("maps the refusal of a set of a finished workout (migration 0034) to its own safe answer", async () => {
    queue("set_logs", { error: { code: "55000", message: "set_of_finished_workout: a set of a finished workout cannot be deleted", details: "secret detail", hint: "secret hint" } });
    await deleteSetAction(form({ setId: ids.set, workoutLogId: ids.log, confirm: "yes" }));
    expect(mocks.redirect).toHaveBeenCalledTimes(1);
    // Only a fixed code goes to the address, nothing of the message, the details or the hint
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=set_finished`, locale: "es" });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("does not take another error with the same code for the refusal: it stays the generic failure", async () => {
    queue("set_logs", { error: { code: "55000", message: "a finished workout cannot be reopened" } });
    await deleteSetAction(form({ setId: ids.set, workoutLogId: ids.log, confirm: "yes" }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=delete_failed`, locale: "es" });
  });

  it("sends the person to login without a session", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await deleteSetAction(form({ setId: ids.set, workoutLogId: ids.log, confirm: "yes" }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(callsOn("set_logs", "delete")).toHaveLength(0);
  });
});

describe("finishWorkoutAction", () => {
  it("finishes through the database function with only the id of the workout", async () => {
    mocks.rpc.mockResolvedValue({ data: "2026-11-04T10:00:00Z", error: null });
    await finishWorkoutAction(form({ workoutLogId: ids.log, ended_at: "2020-01-01", prescribed_load_kg: "999", user_id: "someone-else" }));
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("finish_workout", { p_log: ids.log });
    // The end and the snapshot are written by the function, not by a table update
    expect(callsOn("workout_logs", "update")).toHaveLength(0);
    expect(callsOn("workout_log_prescriptions", "insert")).toHaveLength(0);
    expect(mocks.revalidatePath).toHaveBeenCalledWith(`/es/app/log/${ids.log}`);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/log", locale: "es" });
  });

  it("treats a workout that is already finished as done, and says so when it is not the own one", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "55000", message: "the workout is already finished" } });
    await finishWorkoutAction(form({ workoutLogId: ids.log }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/log", locale: "es" });
    expect(mocks.redirect).not.toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=finish_failed`, locale: "es" });
    mocks.redirect.mockReset();
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "P0002", message: "workout not found" } });
    await finishWorkoutAction(form({ workoutLogId: ids.log }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=finish_failed`, locale: "es" });
  });

  it("says so when the workout could not be finished (55006), it is not read as already finished", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "55006", message: "the workout could not be finished" } });
    await finishWorkoutAction(form({ workoutLogId: ids.log }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=finish_failed`, locale: "es" });
    expect(mocks.redirect).not.toHaveBeenCalledWith({ href: "/app/log", locale: "es" });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("says so when the database fails, and when the answer is not a date", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "57P01" } });
    await finishWorkoutAction(form({ workoutLogId: ids.log }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=finish_failed`, locale: "es" });
    mocks.redirect.mockReset();
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    await finishWorkoutAction(form({ workoutLogId: ids.log }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=finish_failed`, locale: "es" });
  });

  it("ignores an id that is not a UUID, and sends the person to login without a session", async () => {
    await finishWorkoutAction(form({ workoutLogId: "x" }));
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.recorded).toHaveLength(0);
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await finishWorkoutAction(form({ workoutLogId: ids.log }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

const planned = {
  workout: "00000000-0000-4000-8000-0000000000f1",
  otherWorkout: "00000000-0000-4000-8000-0000000000f2",
  line: "00000000-0000-4000-8000-0000000000f3",
  program: "00000000-0000-4000-8000-0000000000f4",
  stranger: "00000000-0000-4000-8000-0000000000f5",
};

describe("startPlannedWorkoutAction", () => {
  const ownSession = { data: { id: planned.workout, kind: "gym", program_weeks: { programs: { user_id: ids.user } } } };

  it("opens a workout linked to the session and keeps only the link", async () => {
    queue("workouts", ownSession);
    queue("workout_logs", { data: [] }, { data: [] }, { data: { id: ids.log } });
    queue("profiles", { data: { timezone: "Europe/Madrid" } });
    await startPlannedWorkoutAction(form({ workoutId: planned.workout }));

    const [insert] = callsOn("workout_logs", "insert");
    const row = insert?.args[0] as Record<string, unknown>;
    expect(Object.keys(row).sort()).toEqual(["performed_on", "started_at", "user_id", "workout_id"]);
    expect(row).toMatchObject({ user_id: ids.user, workout_id: planned.workout });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}`, locale: "es" });
  });

  describe("a past session (issue 325)", () => {
    const routine = (over: Record<string, unknown> = {}) => ({ data: { id: planned.workout, kind: "gym", program_weeks: { programs: { user_id: ids.user, starts_on: "2026-11-02", status: "active", ...over } } } });
    const back = (error: string) => ({ href: `/app/programs/${planned.program}/sessions/${planned.workout}?error=${error}`, locale: "es" });
    const start = (values: Record<string, string>) => startPlannedWorkoutAction(form({ workoutId: planned.workout, programId: planned.program, ...values }));
    const inserted = () => callsOn("workout_logs", "insert").map((call) => (call.args[0] as { performed_on: string }).performed_on);
    const ready = (session = routine(), result: Result = { data: { id: ids.log } }) => {
      queue("workouts", session);
      queue("workout_logs", { data: [] }, { data: [] }, result);
      queue("profiles", { data: { timezone: "Europe/Madrid" } });
    };

    beforeEach(() => {
      vi.useFakeTimers();
      // 23:30 UTC of the 27th is already the 28th in Madrid
      vi.setSystemTime(new Date("2026-11-27T23:30:00Z"));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("dates the log with the chosen day: the planned one, another one, or the edges of the routine", async () => {
      for (const [values, day] of [
        [{ day: "2026-11-23", otherDay: "" }, "2026-11-23"],
        [{ day: "other", otherDay: "2026-11-10" }, "2026-11-10"],
        [{ day: "2026-11-02" }, "2026-11-02"],
        [{ day: "2026-11-28" }, "2026-11-28"],
      ] as const) {
        mocks.recorded.length = 0;
        ready();
        await start(values);
        expect(inserted()).toEqual([day]);
      }
      expect(mocks.redirect).toHaveBeenLastCalledWith({ href: `/app/log/${ids.log}`, locale: "es" });
    });

    it("dates a start with no day field today in the time zone of the person", async () => {
      ready();
      await start({});
      expect(inserted()).toEqual(["2026-11-28"]);
    });

    it("refuses a day before the start, a future day, no date and garbage, and writes nothing", async () => {
      for (const values of [{ day: "2026-11-01" }, { day: "2026-11-29" }, { day: "other", otherDay: "" }, { day: "other" }, { day: "yesterday" }, { day: "" }] as Record<string, string>[]) {
        mocks.recorded.length = 0;
        mocks.redirect.mockClear();
        ready();
        await start(values);
        expect(inserted(), JSON.stringify(values)).toEqual([]);
        expect(mocks.redirect).toHaveBeenCalledWith(back("invalid_day"));
      }
    });

    it("never drops a date typed next to another choice: it asks which day is meant and writes nothing", async () => {
      for (const values of [{ day: "2026-11-23", otherDay: "2026-11-10" }, { day: "2026-11-28", otherDay: "2026-11-10" }, { otherDay: "2026-11-10" }] as Record<string, string>[]) {
        mocks.recorded.length = 0;
        mocks.redirect.mockClear();
        ready();
        await start(values);
        expect(inserted(), JSON.stringify(values)).toEqual([]);
        expect(mocks.redirect).toHaveBeenCalledWith(back("day_conflict"));
      }
    });

    it("says an open log of the session has another day than the one asked, and nothing when it is the same", async () => {
      const resume = (values: Record<string, string>) => {
        mocks.recorded.length = 0;
        mocks.redirect.mockClear();
        queue("workouts", routine());
        queue("workout_logs", { data: [{ id: ids.log, performed_on: "2026-11-23" }] });
        queue("profiles", { data: { timezone: "Europe/Madrid" } });
        return start(values);
      };
      const plain = { href: `/app/log/${ids.log}`, locale: "es" };
      const noticed = { href: `/app/log/${ids.log}?notice=resumed_other_day`, locale: "es" };
      for (const [values, expected] of [
        [{ day: "2026-11-23", otherDay: "" }, plain],
        [{ day: "other", otherDay: "2026-11-23" }, plain],
        [{ day: "2026-11-28" }, noticed],
        [{ day: "other", otherDay: "2026-11-10" }, noticed],
        [{ day: "2026-11-23", otherDay: "2026-11-10" }, noticed],
        // A start with no choice asks for today, the 28th in Madrid
        [{}, noticed],
      ] as [Record<string, string>, typeof plain][]) {
        await resume(values);
        expect(inserted()).toEqual([]);
        expect(mocks.redirect, JSON.stringify(values)).toHaveBeenCalledWith(expected);
      }
    });

    it("says so when two taps raced and the open log of the session has another day", async () => {
      queue("workouts", routine());
      queue("workout_logs", { data: [] }, { data: [] }, { error: { code: "23505" } }, { data: [{ id: ids.log, workout_id: planned.workout, performed_on: "2026-11-20" }] });
      queue("profiles", { data: { timezone: "UTC" } });
      await start({ day: "2026-11-23" });
      expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?notice=resumed_other_day`, locale: "es" });
    });

    it("gives a draft or a routine with no start only today", async () => {
      for (const over of [{ status: "draft" }, { starts_on: null }]) {
        mocks.recorded.length = 0;
        ready(routine(over));
        await start({ day: "2026-11-23" });
        expect(inserted()).toEqual([]);
        expect(mocks.redirect).toHaveBeenLastCalledWith(back("invalid_day"));
      }
    });

    it("says the day could not be used when the database refuses it, and nothing of its message", async () => {
      ready(routine(), { error: { code: "23514", message: "performed_on_out_of_window: secret detail" } });
      await start({ day: "2026-11-23" });
      expect(mocks.redirect).toHaveBeenCalledWith(back("invalid_day"));
      mocks.redirect.mockClear();
      ready(routine(), { error: { code: "23514", message: "another check" } });
      await start({ day: "2026-11-23" });
      expect(mocks.redirect).toHaveBeenCalledWith(back("start_failed"));
    });

    it("reads the start and the status of the routine with the session", async () => {
      ready();
      await start({ day: "2026-11-23" });
      expect(callsOn("workouts", "select")[0]!.args[0]).toBe("id, kind, program_weeks(programs(user_id, starts_on, status))");
    });
  });

  it("refuses a session of the program of someone else, and a forged id", async () => {
    queue("workouts", { data: { id: planned.workout, kind: "gym", program_weeks: { programs: { user_id: ids.set } } } });
    await startPlannedWorkoutAction(form({ workoutId: planned.workout }));
    expect(callsOn("workout_logs", "insert")).toHaveLength(0);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/log?error=start_failed", locale: "es" });

    mocks.redirect.mockReset();
    queue("workouts", { data: null });
    await startPlannedWorkoutAction(form({ workoutId: planned.stranger, programId: planned.program }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/programs/${planned.program}/sessions/${planned.stranger}?error=start_failed`, locale: "es" });
    expect(callsOn("workout_logs", "insert")).toHaveLength(0);
  });

  it("ignores ids that are not UUIDs without touching the database", async () => {
    await startPlannedWorkoutAction(form({ workoutId: "1 OR 1=1" }));
    expect(mocks.recorded).toHaveLength(0);
  });

  it("only starts gym sessions", async () => {
    queue("workouts", { data: { id: planned.workout, kind: "rest", program_weeks: { programs: { user_id: ids.user } } } });
    await startPlannedWorkoutAction(form({ workoutId: planned.workout }));
    expect(callsOn("workout_logs", "insert")).toHaveLength(0);
  });

  it("resumes the open workout of the same session instead of creating another", async () => {
    queue("workouts", ownSession);
    queue("workout_logs", { data: [{ id: ids.log, performed_on: new Date().toISOString().slice(0, 10) }] });
    queue("profiles", { data: { timezone: "UTC" } });
    await startPlannedWorkoutAction(form({ workoutId: planned.workout }));
    expect(callsOn("workout_logs", "insert")).toHaveLength(0);
    const eq = callsOn("workout_logs", "eq").map((call) => call.args);
    expect(eq).toEqual(expect.arrayContaining([["user_id", ids.user], ["workout_id", planned.workout]]));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}`, locale: "es" });
  });

  it("asks to finish another open workout first", async () => {
    queue("workouts", ownSession);
    queue("workout_logs", { data: [] }, { data: [{ id: ids.set }] });
    await startPlannedWorkoutAction(form({ workoutId: planned.workout }));
    expect(callsOn("workout_logs", "insert")).toHaveLength(0);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log?error=open_workout&open=${ids.set}`, locale: "es" });
  });

  it("resumes the same session when two taps raced and the database refused the second", async () => {
    queue("workouts", ownSession);
    queue("workout_logs", { data: [] }, { data: [] }, { error: { code: "23505" } }, { data: [{ id: ids.log, workout_id: planned.workout, performed_on: new Date().toISOString().slice(0, 10) }] });
    queue("profiles", { data: { timezone: "UTC" } });
    await startPlannedWorkoutAction(form({ workoutId: planned.workout }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}`, locale: "es" });
  });

  it("asks to finish the open workout of another session when the race was lost to it, and links to it", async () => {
    queue("workouts", ownSession);
    queue("workout_logs", { data: [] }, { data: [] }, { error: { code: "23505" } }, { data: [{ id: ids.log, workout_id: planned.otherWorkout }] });
    queue("profiles", { data: { timezone: "UTC" } });
    await startPlannedWorkoutAction(form({ workoutId: planned.workout, programId: planned.program }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/programs/${planned.program}/sessions/${planned.workout}?error=open_workout&open=${ids.log}`, locale: "es" });
  });

  it("goes back with an error when the database refuses the link", async () => {
    queue("workouts", ownSession);
    queue("workout_logs", { data: [] }, { data: [] }, { error: { code: "42501" } });
    queue("profiles", { data: { timezone: "UTC" } });
    await startPlannedWorkoutAction(form({ workoutId: planned.workout }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/log?error=start_failed", locale: "es" });
  });

  it("sends the person to login without a session", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await startPlannedWorkoutAction(form({ workoutId: planned.workout }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.recorded).toHaveLength(0);
  });
});

describe("addSetAction against a planned line", () => {
  const plannedLog = { data: { id: ids.log, ended_at: null, workout_id: planned.workout } };
  const line = (overrides: Record<string, unknown> = {}) => ({
    data: { id: planned.line, exercise_id: ids.exercise, measure: "reps", load_type: "percent_1rm", load_rule: "total", workout_sections: { workout_id: planned.workout }, ...overrides },
  });
  const linked = (overrides: Record<string, string> = {}) => setForm({ workoutExerciseId: planned.line, measure: "reps", ...overrides });

  it("stores the link and nothing else of the prescription", async () => {
    queue("workout_logs", plannedLog);
    queue("workout_exercises", line());
    queue("bars", bar20);
    queue("set_logs", { data: [] }, {});
    expect(await addSetAction({}, linked())).toEqual({ saved: true });
    const stored = callsOn("set_logs", "insert")[0]?.args[0] as Record<string, unknown>;
    expect(stored).toMatchObject({ workout_exercise_id: planned.line, measure: "reps", reps: 5, load_kg: 100, entered_value: 100 });
    for (const key of ["sets", "percent_1rm", "reps_min", "reps_max", "load_type", "target_rpe"]) expect(stored).not.toHaveProperty(key);
  });

  it("refuses a line of another workout, another exercise or another measure", async () => {
    for (const bad of [
      line({ workout_sections: { workout_id: planned.otherWorkout } }),
      line({ exercise_id: ids.bar }),
      line({ measure: "seconds" }),
      { data: null },
    ]) {
      queue("workout_logs", plannedLog);
      queue("workout_exercises", bad);
      expect(await addSetAction({}, linked())).toEqual({ error: "invalid_input" });
    }
    expect(callsOn("set_logs", "insert")).toHaveLength(0);
  });

  it("refuses a link on a free workout", async () => {
    queue("workout_logs", openWorkout);
    expect(await addSetAction({}, linked())).toEqual({ error: "invalid_input" });
    expect(callsOn("workout_exercises", "select")).toHaveLength(0);
    expect(callsOn("set_logs", "insert")).toHaveLength(0);
  });

  it("stores seconds above 200 for a timed line", async () => {
    queue("workout_logs", plannedLog);
    queue("workout_exercises", line({ measure: "seconds", load_type: "bodyweight" }));
    queue("set_logs", { data: [] }, {});
    expect(await addSetAction({}, linked({ measure: "seconds", reps: "300", barId: "", weightValue: "20" }))).toEqual({ saved: true });
    expect(callsOn("set_logs", "insert")[0]?.args[0]).toMatchObject({ measure: "seconds", reps: 300 });
  });

  it("does not accept more than 200 reps for a line counted in reps", async () => {
    expect(await addSetAction({}, linked({ reps: "300" }))).toEqual({ error: "invalid_input" });
    expect(mocks.recorded).toHaveLength(0);
  });

  it("allows a zero as a blank weight on a bodyweight line and on one added to the body weight", async () => {
    queue("workout_logs", plannedLog);
    queue("workout_exercises", line({ load_type: "bodyweight", load_rule: "added_to_bodyweight" }));
    queue("set_logs", { data: [] }, {});
    expect(await addSetAction({}, linked({ weightValue: "0", barId: "" }))).toEqual({ saved: true });
    expect(callsOn("set_logs", "insert")[0]?.args[0]).toMatchObject({ load_kg: null, entered_value: null });

    queue("workout_logs", plannedLog);
    queue("workout_exercises", line({ load_type: "fixed_kg", load_rule: "added_to_bodyweight" }));
    queue("set_logs", { data: [] }, {});
    expect(await addSetAction({}, linked({ weightValue: "0", barId: "" }))).toEqual({ saved: true });

    // Zero on a line that needs a load is still refused, and so is zero on a free set
    queue("workout_logs", plannedLog);
    queue("workout_exercises", line({ load_type: "fixed_kg", load_rule: "total" }));
    expect(await addSetAction({}, linked({ weightValue: "0", barId: "" }))).toEqual({ error: "invalid_input" });
    expect(await addSetAction({}, setForm({ weightValue: "0" }))).toEqual({ error: "invalid_input" });
    expect(callsOn("set_logs", "insert")).toHaveLength(2);
  });

  it("stores the measure of a free set too, so it never reads as repetitions", async () => {
    queue("workout_logs", openWorkout);
    queue("set_logs", { data: [] }, {});
    await addSetAction({}, setForm({ barId: "", measure: "seconds", reps: "300", weightValue: "10" }));
    expect(callsOn("set_logs", "insert")[0]?.args[0]).toMatchObject({ measure: "seconds", reps: 300 });
    expect(callsOn("set_logs", "insert")[0]?.args[0]).not.toHaveProperty("workout_exercise_id");
  });

  it("saves the time of a distance, and refuses a time that makes no sense", async () => {
    const run = { barId: "", measure: "meters", reps: "5200", weightValue: "10" };
    queue("workout_logs", openWorkout);
    queue("set_logs", { data: [] }, {});
    expect(await addSetAction({}, setForm({ ...run, durationMinutes: "29", durationSecs: "5" }))).toEqual({ saved: true });
    expect(callsOn("set_logs", "insert")[0]?.args[0]).toMatchObject({ reps: 5200, duration_seconds: 1745 });
    for (const bad of [{ durationMinutes: "29", durationSecs: "60" }, { durationMinutes: "-1", durationSecs: "" }, { durationMinutes: "abc", durationSecs: "" }, { durationMinutes: "0", durationSecs: "0" }]) {
      expect(await addSetAction({}, setForm({ ...run, ...bad }))).toEqual({ error: "invalid_input" });
    }
  });

  it("saves a free run without a weight, and only a distance of an exercise that allows it", async () => {
    const run = { barId: "", measure: "meters", reps: "5200", weightValue: "", durationMinutes: "29", durationSecs: "5" };
    queue("workout_logs", openWorkout);
    queue("exercises", { data: { category: "conditioning", equipment: "bodyweight" } });
    queue("set_logs", { data: [] }, {});
    expect(await addSetAction({}, setForm(run))).toEqual({ saved: true });
    expect(callsOn("set_logs", "insert")[0]?.args[0]).toMatchObject({ reps: 5200, duration_seconds: 1745, load_kg: null, bar_id: null, entered_value: null });

    for (const exercise of [{ category: "strength", equipment: "dumbbell" }, null]) {
      queue("workout_logs", openWorkout);
      queue("exercises", { data: exercise });
      expect(await addSetAction({}, setForm(run))).toEqual({ error: "invalid_input" });
    }
    expect(callsOn("set_logs", "insert")).toHaveLength(1);
  });

  it("allows a set without weight only on a bodyweight line", async () => {
    queue("workout_logs", plannedLog);
    queue("workout_exercises", line({ load_type: "bodyweight" }));
    queue("set_logs", { data: [] }, {});
    expect(await addSetAction({}, linked({ weightValue: "", barId: "" }))).toEqual({ saved: true });
    expect(callsOn("set_logs", "insert")[0]?.args[0]).toMatchObject({ load_kg: null, bar_id: null, bar_kg: null, entered_value: null });
    expect(callsOn("bars", "select")).toHaveLength(0);

    queue("workout_logs", plannedLog);
    queue("workout_exercises", line({ load_type: "percent_1rm" }));
    expect(await addSetAction({}, linked({ weightValue: "", barId: "" }))).toEqual({ error: "invalid_input" });
    expect(callsOn("set_logs", "insert")).toHaveLength(1);
  });

  it("saves a planned run of an effort line without a weight, and no other effort line", async () => {
    const run = { measure: "meters", reps: "5000", weightValue: "", barId: "" };
    queue("workout_logs", plannedLog);
    queue("workout_exercises", line({ measure: "meters", load_type: "rpe" }));
    queue("exercises", { data: { category: "conditioning", equipment: "bodyweight" } });
    queue("set_logs", { data: [] }, {});
    expect(await addSetAction({}, linked(run))).toEqual({ saved: true });
    expect(callsOn("set_logs", "insert")[0]?.args[0]).toMatchObject({ reps: 5000, load_kg: null });

    // A distance of a loaded exercise, and a run whose line names a load, still need their weight
    queue("workout_logs", plannedLog);
    queue("workout_exercises", line({ measure: "meters", load_type: "rpe" }));
    queue("exercises", { data: { category: "strength", equipment: "dumbbell" } });
    expect(await addSetAction({}, linked(run))).toEqual({ error: "invalid_input" });
    queue("workout_logs", plannedLog);
    queue("workout_exercises", line({ measure: "meters", load_type: "fixed_kg" }));
    expect(await addSetAction({}, linked(run))).toEqual({ error: "invalid_input" });
    expect(callsOn("set_logs", "insert")).toHaveLength(1);
  });

  it("does not allow a free set without weight", async () => {
    expect(await addSetAction({}, setForm({ weightValue: "" }))).toEqual({ error: "invalid_input" });
    expect(mocks.recorded).toHaveLength(0);
  });

  it("tells an outage while reading the line", async () => {
    queue("workout_logs", plannedLog);
    queue("workout_exercises", { error: { code: "57P01" } });
    expect(await addSetAction({}, linked())).toEqual({ error: "unavailable" });
  });
});

describe("discardWorkoutAction", () => {
  const home = { href: "/app", locale: "es" };
  const own = { data: { id: ids.log } };
  const argsOf = (table: string, method: string) => callsOn(table, method).map((call) => call.args);

  it("discards an open log with no sets directly, filtered by id, owner and open, and revalidates Today, the logs and the routines", async () => {
    queue("workout_logs", own, { data: [{ id: ids.log }] });
    queue("set_logs", { count: 0 }, { count: 0 });
    await discardWorkoutAction(form({ workoutLogId: ids.log }));
    expect(callsOn("workout_logs", "delete")).toHaveLength(1);
    expect(argsOf("workout_logs", "eq")).toEqual(expect.arrayContaining([["id", ids.log], ["user_id", ids.user]]));
    expect(argsOf("workout_logs", "is")).toContainEqual(["ended_at", null]);
    // Only the log is deleted, the sets go with it by the cascade of the database. No other table is written
    for (const table of ["set_logs", "workouts", "workout_exercises", "workout_log_prescriptions", "programs"]) {
      for (const method of ["delete", "update", "insert"]) expect(callsOn(table, method)).toHaveLength(0);
    }
    const paths = mocks.revalidatePath.mock.calls.map((call) => call[0]);
    expect(paths).toEqual(expect.arrayContaining(["/es/app", "/es/app/log", `/es/app/log/${ids.log}`, "/[locale]/app/programs/[id]", "/[locale]/app/programs/[id]/sessions/[workoutId]"]));
    expect(mocks.redirect).toHaveBeenCalledWith(home);
  });

  it("refuses a log with sets when the form does not carry the confirmation, so a stale page deletes nothing", async () => {
    queue("workout_logs", own);
    queue("set_logs", { count: 3 });
    await discardWorkoutAction(form({ workoutLogId: ids.log }));
    for (const value of ["no", "true", "YES", ""]) {
      queue("workout_logs", own);
      queue("set_logs", { count: 3 });
      await discardWorkoutAction(form({ workoutLogId: ids.log, confirm: value }));
    }
    expect(callsOn("workout_logs", "delete")).toHaveLength(0);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=discard_confirm`, locale: "es" });
    expect(mocks.redirect).not.toHaveBeenCalledWith(home);
  });

  it("discards a log with sets when the confirmation is present", async () => {
    queue("workout_logs", own, { data: [{ id: ids.log }] });
    queue("set_logs", { count: 3 });
    await discardWorkoutAction(form({ workoutLogId: ids.log, confirm: "yes" }));
    expect(callsOn("workout_logs", "delete")).toHaveLength(1);
    expect(mocks.redirect).toHaveBeenCalledWith(home);
  });

  it("does not touch the log of someone else, a finished one or a missing one, and answers the same for all", async () => {
    // Row level security and the filters leave no row: the three cases look the same from here
    queue("workout_logs", { data: null });
    await discardWorkoutAction(form({ workoutLogId: ids.log, confirm: "yes" }));
    expect(argsOf("workout_logs", "eq")).toEqual(expect.arrayContaining([["user_id", ids.user]]));
    expect(argsOf("workout_logs", "is")).toContainEqual(["ended_at", null]);
    expect(callsOn("workout_logs", "delete")).toHaveLength(0);
    expect(mocks.recorded.map((entry) => entry.table)).not.toContain("set_logs");
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    expect(mocks.redirect).toHaveBeenCalledTimes(1);
    expect(mocks.redirect).toHaveBeenCalledWith(home);
  });

  it("filters the delete too, so a log finished between the check and the delete is not removed and says nothing", async () => {
    queue("workout_logs", own, { data: [] });
    queue("set_logs", { count: 0 }, { count: 0 });
    await discardWorkoutAction(form({ workoutLogId: ids.log }));
    const deleteEntry = mocks.recorded.filter((entry) => entry.table === "workout_logs").find((entry) => entry.calls.some((call) => call.method === "delete"));
    expect(deleteEntry?.calls).toEqual(expect.arrayContaining([{ method: "eq", args: ["user_id", ids.user] }, { method: "is", args: ["ended_at", null] }]));
    expect(mocks.redirect).toHaveBeenCalledWith(home);
  });

  it("ignores an id that is not a UUID without touching the database", async () => {
    for (const value of ["x", "", "00000000-0000-4000-8000-0000000000b1' or 1=1"]) await discardWorkoutAction(form({ workoutLogId: value, confirm: "yes" }));
    await discardWorkoutAction(new FormData());
    expect(mocks.recorded).toHaveLength(0);
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("sends the person to login without a session and touches nothing", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await discardWorkoutAction(form({ workoutLogId: ids.log, confirm: "yes" }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.recorded).toHaveLength(0);
  });

  it("says so when the sets cannot be counted or the delete fails, and never deletes after an unknown count", async () => {
    queue("workout_logs", own);
    queue("set_logs", { error: { code: "57P01" } });
    await discardWorkoutAction(form({ workoutLogId: ids.log, confirm: "yes" }));
    expect(callsOn("workout_logs", "delete")).toHaveLength(0);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=discard_failed`, locale: "es" });
    mocks.redirect.mockReset();
    mocks.recorded.length = 0;
    queue("workout_logs", own, { error: { code: "42501" } });
    queue("set_logs", { count: 0 }, { count: 0 });
    await discardWorkoutAction(form({ workoutLogId: ids.log }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=discard_failed`, locale: "es" });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("discards a log with sets only for exactly one confirm=yes: a repeated field, a file or another value are refused", async () => {
    const attempts: FormData[] = [];
    const repeated = form({ workoutLogId: ids.log, confirm: "no" });
    repeated.append("confirm", "yes");
    attempts.push(repeated);
    const reversed = form({ workoutLogId: ids.log, confirm: "yes" });
    reversed.append("confirm", "no");
    attempts.push(reversed);
    const twice = form({ workoutLogId: ids.log, confirm: "yes" });
    twice.append("confirm", "yes");
    attempts.push(twice);
    const file = form({ workoutLogId: ids.log });
    file.set("confirm", new File(["yes"], "yes"));
    attempts.push(file);
    for (const attempt of attempts) {
      queue("workout_logs", own);
      queue("set_logs", { count: 2 }, { count: 2 });
      await discardWorkoutAction(attempt);
    }
    expect(callsOn("workout_logs", "delete")).toHaveLength(0);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("deletes with the confirmation even when there are no sets", async () => {
    queue("workout_logs", own, { data: [{ id: ids.log }] });
    queue("set_logs", { count: 0 });
    await discardWorkoutAction(form({ workoutLogId: ids.log, confirm: "yes" }));
    expect(callsOn("workout_logs", "delete")).toHaveLength(1);
    expect(mocks.redirect).toHaveBeenCalledWith(home);
  });

  it("counts again right before an unconfirmed delete and refuses if a set appeared in between", async () => {
    queue("workout_logs", own);
    queue("set_logs", { count: 0 }, { count: 1 });
    await discardWorkoutAction(form({ workoutLogId: ids.log }));
    expect(callsOn("workout_logs", "delete")).toHaveLength(0);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=discard_confirm`, locale: "es" });
    // A failed second count is an outage and deletes nothing either
    mocks.redirect.mockReset();
    queue("workout_logs", own);
    queue("set_logs", { count: 0 }, { error: { code: "57P01" } });
    await discardWorkoutAction(form({ workoutLogId: ids.log }));
    expect(callsOn("workout_logs", "delete")).toHaveLength(0);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=discard_failed`, locale: "es" });
  });

  it("tells an outage of the first read apart from a log that is not there", async () => {
    queue("workout_logs", { error: { code: "57P01" } });
    await discardWorkoutAction(form({ workoutLogId: ids.log }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=discard_failed`, locale: "es" });
    expect(callsOn("workout_logs", "delete")).toHaveLength(0);
  });

  it("has no route handler that imports the action and no link that points to it", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const root = join(import.meta.dirname, "..", "..");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) {
          const source = readFileSync(path, "utf8");
          if (/^route\.tsx?$/.test(name) && source.includes("discardWorkoutAction")) offenders.push(`${path}: route handler`);
          if (/href=\{?["`][^"`]*discard/i.test(source)) offenders.push(`${path}: link`);
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
