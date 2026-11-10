import { beforeEach, describe, expect, it, vi } from "vitest";

type Result = { data?: unknown; error?: unknown; count?: number | null };
type Call = { method: string; args: unknown[] };
type Recorded = { table: string; calls: Call[] };

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  redirect: vi.fn(),
  revalidatePath: vi.fn(),
  queues: new Map<string, { data?: unknown; error?: unknown; count?: number | null }[]>(),
  recorded: [] as { table: string; calls: { method: string; args: unknown[] }[] }[],
}));

// A fake client that records every call and answers from queues, one answer per query
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    from: (table: string) => {
      const entry: Recorded = { table, calls: [] };
      mocks.recorded.push(entry);
      const result: Result = mocks.queues.get(table)?.shift() ?? {};
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "insert", "update", "upsert", "delete", "eq", "in", "limit", "single", "maybeSingle"]) {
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

import { createExerciseAction, deleteExerciseAction, updateExerciseAction } from "./exercises";

const user = "00000000-0000-4000-8000-0000000000a1";
const other = "00000000-0000-4000-8000-0000000000b2";
const exercise = "00000000-0000-4000-8000-0000000000c3";

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const valid = { nameEs: "Sentadilla búlgara", nameEn: "Bulgarian split squat", descriptionEs: "", descriptionEn: "", category: "strength", equipment: "dumbbell" };

const queue = (table: string, ...results: Result[]) => mocks.queues.set(table, results);
const calls = (table: string, method?: string) => mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls.filter((call) => !method || call.method === method));
const tables = () => mocks.recorded.map((entry) => entry.table);
/** The three answers of the use count, in the order of the tables */
const unused = () => {
  queue("workout_exercises", { count: 0 });
  queue("set_logs", { count: 0 });
  queue("one_rep_maxes", { count: 0 });
  queue("workout_log_prescriptions", { count: 0 });
};

beforeEach(() => {
  mocks.recorded.length = 0;
  mocks.queues.clear();
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } }, error: null });
  mocks.redirect.mockReset();
  mocks.revalidatePath.mockReset();
});

describe("createExerciseAction", () => {
  it("rejects invalid input before touching the database", async () => {
    for (const fields of [
      { ...valid, nameEs: "", nameEn: "" },
      { ...valid, nameEs: "x".repeat(121) },
      { ...valid, nameEn: "***", nameEs: "" },
      { ...valid, descriptionEs: "x".repeat(2001) },
      { ...valid, category: "power" },
      { ...valid, equipment: "x".repeat(81) },
    ]) {
      expect(await createExerciseAction({}, form(fields))).toEqual({ error: "invalid_input" });
    }
    expect(mocks.recorded).toHaveLength(0);
  });

  it("sends a person who is not signed in to the login and writes nothing", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await createExerciseAction({}, form(valid));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.recorded).toHaveLength(0);
  });

  it("inserts a private exercise owned by the session user and ignores forged owner, origin and slug", async () => {
    queue("exercises", { data: [{ slug: "back-squat" }] }, { data: { id: exercise } });
    await createExerciseAction({}, form({ ...valid, createdBy: other, created_by: other, isPublic: "true", is_public: "true", slug: "back-squat", userId: other }));
    const insert = calls("exercises", "insert")[0]?.args[0] as Record<string, unknown>;
    expect(insert).toEqual({ slug: "sentadilla-bulgara", category: "strength", equipment: "dumbbell", is_public: false, created_by: user });
    expect(JSON.stringify(mocks.recorded)).not.toContain(other);
    expect(calls("exercise_translations", "insert")[0]?.args[0]).toEqual([
      { exercise_id: exercise, locale: "es", name: "Sentadilla búlgara", description: null },
      { exercise_id: exercise, locale: "en", name: "Bulgarian split squat", description: null },
    ]);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/programs/exercises/${exercise}?saved=1`, locale: "es" });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/es/app/programs/exercises");
  });

  it("copies the one name that was written into the other language", async () => {
    queue("exercises", { data: [] }, { data: { id: exercise } });
    await createExerciseAction({}, form({ ...valid, nameEs: "Remo", nameEn: "" }));
    const names = calls("exercise_translations", "insert")[0]?.args[0] as { name: string }[];
    expect(names.map((row) => row.name)).toEqual(["Remo", "Remo"]);
  });

  it("avoids every visible slug, the public ones and the own ones", async () => {
    queue("exercises", { data: [{ slug: "sentadilla-bulgara" }, { slug: "sentadilla-bulgara-2" }] }, { data: { id: exercise } });
    await createExerciseAction({}, form(valid));
    expect((calls("exercises", "insert")[0]?.args[0] as { slug: string }).slug).toBe("sentadilla-bulgara-3");
  });

  it("tries the next free slug when another request took it first (unique violation)", async () => {
    queue("exercises", { data: [] }, { error: { code: "23505" } }, { data: { id: exercise } });
    await createExerciseAction({}, form(valid));
    expect(calls("exercises", "insert").map((call) => (call.args[0] as { slug: string }).slug)).toEqual(["sentadilla-bulgara", "sentadilla-bulgara-2"]);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/programs/exercises/${exercise}?saved=1`, locale: "es" });
  });

  it("removes the exercise again when its names cannot be saved, scoped to the owner", async () => {
    queue("exercises", { data: [] }, { data: { id: exercise } }, {});
    queue("exercise_translations", { error: { code: "XX000" } });
    expect(await createExerciseAction({}, form(valid))).toEqual({ error: "save_failed" });
    const removal = calls("exercises", "eq");
    expect(removal).toEqual(expect.arrayContaining([{ method: "eq", args: ["created_by", user] }, { method: "eq", args: ["is_public", false] }]));
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("stops at the limit of the library instead of guessing a slug it cannot see", async () => {
    queue("exercises", { data: Array.from({ length: 999 }, (_, index) => ({ slug: `s-${index}` })) });
    expect(await createExerciseAction({}, form(valid))).toEqual({ error: "limit_reached" });
    expect(calls("exercises", "insert")).toHaveLength(0);
  });

  it("answers with a message and no raw error when the database refuses", async () => {
    queue("exercises", { data: [] }, { error: { code: "42501", message: "new row violates row-level security policy" } });
    const state = await createExerciseAction({}, form(valid));
    expect(state).toEqual({ error: "save_failed" });
    expect(JSON.stringify(state)).not.toContain("row-level");
  });
});

// A lone surrogate cannot arrive through FormData (it turns into U+FFFD), the schema test covers it
describe("unsafe text", () => {
  it.each(["a\u0000b", "a\u202eb", "a\u200bb", "Press\nbanca"])("is invalid input, not a save failure, and writes nothing (%j)", async (name) => {
    expect(await createExerciseAction({}, form({ ...valid, nameEs: name }))).toEqual({ error: "invalid_input" });
    expect(await updateExerciseAction({}, form({ ...valid, nameEn: name, exerciseId: exercise }))).toEqual({ error: "invalid_input" });
    expect(mocks.recorded).toHaveLength(0);
  });
});

describe("updateExerciseAction", () => {
  const edit = { ...valid, exerciseId: exercise };

  it("rejects a bad id or bad values before touching the database", async () => {
    expect(await updateExerciseAction({}, form({ ...edit, exerciseId: "not-a-uuid" }))).toEqual({ error: "invalid_input" });
    expect(await updateExerciseAction({}, form({ ...edit, nameEs: "x".repeat(121) }))).toEqual({ error: "invalid_input" });
    expect(await updateExerciseAction({}, form({ ...edit, category: "x" }))).toEqual({ error: "invalid_input" });
    expect(mocks.recorded).toHaveLength(0);
  });

  it("updates only the category and the equipment of a private exercise of the session user, never the slug or the owner", async () => {
    queue("exercises", { data: { id: exercise } }, { data: [{ id: exercise }] });
    await updateExerciseAction({}, form({ ...edit, slug: "hacked", createdBy: other, isPublic: "true" }));
    expect(calls("exercises", "update")[0]?.args[0]).toEqual({ category: "strength", equipment: "dumbbell" });
    expect(calls("exercises", "eq").map((call) => call.args)).toEqual([["id", exercise], ["created_by", user], ["is_public", false], ["id", exercise], ["created_by", user], ["is_public", false]]);
    // The names are written before the columns
    expect(tables()).toEqual(["exercises", "exercise_translations", "exercises"]);
    expect(calls("exercise_translations", "upsert")[0]?.args).toEqual([
      [
        { exercise_id: exercise, locale: "es", name: "Sentadilla búlgara", description: null },
        { exercise_id: exercise, locale: "en", name: "Bulgarian split squat", description: null },
      ],
      { onConflict: "exercise_id,locale" },
    ]);
    expect(JSON.stringify(mocks.recorded)).not.toContain(other);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/programs/exercises/${exercise}?saved=1`, locale: "es" });
  });

  it("changes nothing for the exercise of another person or a public one: no row matches and the names are not touched", async () => {
    queue("exercises", { data: null });
    expect(await updateExerciseAction({}, form(edit))).toEqual({ error: "not_found" });
    expect(tables()).toEqual(["exercises"]);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("leaves the columns alone when the names cannot be saved", async () => {
    queue("exercises", { data: { id: exercise } });
    queue("exercise_translations", { error: { code: "23514" } });
    expect(await updateExerciseAction({}, form(edit))).toEqual({ error: "invalid_input" });
    expect(calls("exercises", "update")).toHaveLength(0);
  });

  it("is refused for a person who is not signed in", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await updateExerciseAction({}, form(edit));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.recorded).toHaveLength(0);
  });
});

describe("deleteExerciseAction", () => {
  it("ignores a malformed id", async () => {
    await deleteExerciseAction(form({ exerciseId: "x", confirm: "yes" }));
    expect(mocks.recorded).toHaveLength(0);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("does nothing without the confirmation", async () => {
    await deleteExerciseAction(form({ exerciseId: exercise }));
    expect(mocks.recorded).toHaveLength(0);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/programs/exercises/${exercise}?error=confirm_needed`, locale: "es" });
  });

  it("deletes an unused own exercise, scoped to the owner and the private origin, and goes back to the list", async () => {
    unused();
    queue("exercises", { data: [{ id: exercise }] });
    await deleteExerciseAction(form({ exerciseId: exercise, confirm: "yes" }));
    expect(calls("exercises", "eq").map((call) => call.args)).toEqual([["id", exercise], ["created_by", user], ["is_public", false]]);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/programs/exercises?deleted=1", locale: "es" });
  });

  it("counts the use with the owner on every count, the same way the page does", async () => {
    unused();
    queue("exercises", { data: [{ id: exercise }] });
    await deleteExerciseAction(form({ exerciseId: exercise, confirm: "yes" }));
    expect(calls("workout_exercises", "eq").map((call) => call.args)).toEqual([["exercise_id", exercise], ["workout_sections.workouts.program_weeks.programs.user_id", user]]);
    expect(calls("set_logs", "eq").map((call) => call.args)).toEqual([["exercise_id", exercise], ["workout_logs.user_id", user]]);
    expect(calls("one_rep_maxes", "eq").map((call) => call.args)).toEqual([["exercise_id", exercise], ["user_id", user]]);
    expect(calls("workout_log_prescriptions", "eq").map((call) => call.args)).toEqual([["exercise_id", exercise], ["workout_logs.user_id", user]]);
  });

  it.each([
    ["a routine line", { workout_exercises: 1, set_logs: 0, one_rep_maxes: 0, workout_log_prescriptions: 0 }],
    ["a logged set", { workout_exercises: 0, set_logs: 3, one_rep_maxes: 0, workout_log_prescriptions: 0 }],
    ["a saved max", { workout_exercises: 0, set_logs: 0, one_rep_maxes: 1, workout_log_prescriptions: 0 }],
    ["a prescription kept by a workout", { workout_exercises: 0, set_logs: 0, one_rep_maxes: 0, workout_log_prescriptions: 2 }],
  ])("refuses to delete an exercise used by %s and never sends the delete", async (_name, counts) => {
    for (const [table, count] of Object.entries(counts)) queue(table, { count });
    await deleteExerciseAction(form({ exerciseId: exercise, confirm: "yes" }));
    expect(calls("exercises", "delete")).toHaveLength(0);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/programs/exercises/${exercise}?error=in_use`, locale: "es" });
  });

  it("refuses when the use cannot be counted: with the use unknown nothing is deleted", async () => {
    queue("set_logs", { error: { code: "57P01" } });
    await deleteExerciseAction(form({ exerciseId: exercise, confirm: "yes" }));
    expect(calls("exercises", "delete")).toHaveLength(0);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/programs/exercises/${exercise}?error=delete_failed`, locale: "es" });
  });

  it("answers a foreign key refusal with the in use message and not with the raw error", async () => {
    unused();
    queue("exercises", { error: { code: "23503", message: 'update or delete on table "exercises" violates foreign key constraint' } });
    await deleteExerciseAction(form({ exerciseId: exercise, confirm: "yes" }));
    expect(mocks.redirect).toHaveBeenCalledTimes(1);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/programs/exercises/${exercise}?error=in_use`, locale: "es" });
  });

  it("changes nothing for the exercise of another person or a public one: no row is deleted and it says so", async () => {
    unused();
    queue("exercises", { data: [] });
    await deleteExerciseAction(form({ exerciseId: exercise, confirm: "yes" }));
    expect(mocks.redirect).toHaveBeenCalledTimes(1);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/programs/exercises/${exercise}?error=delete_failed`, locale: "es" });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("is refused for a person who is not signed in", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await deleteExerciseAction(form({ exerciseId: exercise, confirm: "yes" }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.recorded).toHaveLength(0);
  });
});
