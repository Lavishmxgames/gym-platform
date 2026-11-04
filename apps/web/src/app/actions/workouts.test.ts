import { beforeEach, describe, expect, it, vi } from "vitest";

type Result = { data?: unknown; error?: unknown; count?: number | null };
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

import { addSetAction, deleteSetAction, finishWorkoutAction, startWorkoutAction } from "./workouts";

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
  for (const mock of [mocks.getUser, mocks.redirect, mocks.revalidatePath]) mock.mockReset();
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

  it("resumes a workout that is still open instead of creating another", async () => {
    queue("workout_logs", { data: [{ id: ids.log }] });
    await startWorkoutAction();
    expect(callsOn("workout_logs", "insert")).toHaveLength(0);
    expect(callsOn("profiles", "select")).toHaveLength(0);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}`, locale: "es" });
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

  it("sends the person to login without a session", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await startWorkoutAction();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(callsOn("workout_logs", "insert")).toHaveLength(0);
  });
});

describe("deleteSetAction", () => {
  it("ignores ids that are not UUIDs", async () => {
    await deleteSetAction(form({ setId: "1 OR 1=1", workoutLogId: ids.log }));
    await deleteSetAction(form({ setId: ids.set, workoutLogId: "nope" }));
    expect(mocks.recorded).toHaveLength(0);
  });

  it("removes only the set that was asked for and refreshes the screen", async () => {
    queue("set_logs", { data: [{ id: ids.set }] });
    await deleteSetAction(form({ setId: ids.set, workoutLogId: ids.log }));
    expect(callsOn("set_logs", "delete")).toHaveLength(1);
    expect(callsOn("set_logs", "eq")[0]?.args).toEqual(["id", ids.set]);
    expect(mocks.revalidatePath).toHaveBeenCalledWith(`/es/app/log/${ids.log}`);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("says so when nothing was removed, for example a set of someone else", async () => {
    queue("set_logs", { data: [] });
    await deleteSetAction(form({ setId: ids.set, workoutLogId: ids.log }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=delete_failed`, locale: "es" });
  });

  it("says so when the database fails", async () => {
    queue("set_logs", { error: { code: "57P01" } });
    await deleteSetAction(form({ setId: ids.set, workoutLogId: ids.log }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=delete_failed`, locale: "es" });
  });

  it("sends the person to login without a session", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await deleteSetAction(form({ setId: ids.set, workoutLogId: ids.log }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(callsOn("set_logs", "delete")).toHaveLength(0);
  });
});

describe("finishWorkoutAction", () => {
  it("marks the workout as finished once and goes back to the list", async () => {
    queue("workout_logs", { data: [{ id: ids.log }] });
    await finishWorkoutAction(form({ workoutLogId: ids.log }));
    const [update] = callsOn("workout_logs", "update");
    expect(Object.keys(update?.args[0] as object)).toEqual(["ended_at"]);
    expect(callsOn("workout_logs", "eq").map((call) => call.args)).toEqual([["id", ids.log], ["user_id", ids.user]]);
    expect(callsOn("workout_logs", "is")[0]?.args).toEqual(["ended_at", null]);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/log", locale: "es" });
  });

  it("does not overwrite the end of a workout that is already finished", async () => {
    queue("workout_logs", { data: [] });
    await finishWorkoutAction(form({ workoutLogId: ids.log }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=finish_failed`, locale: "es" });
  });

  it("says so when the database fails", async () => {
    queue("workout_logs", { error: { code: "57P01" } });
    await finishWorkoutAction(form({ workoutLogId: ids.log }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/log/${ids.log}?error=finish_failed`, locale: "es" });
  });

  it("ignores an id that is not a UUID, and sends the person to login without a session", async () => {
    await finishWorkoutAction(form({ workoutLogId: "x" }));
    expect(mocks.recorded).toHaveLength(0);
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await finishWorkoutAction(form({ workoutLogId: ids.log }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
  });
});
