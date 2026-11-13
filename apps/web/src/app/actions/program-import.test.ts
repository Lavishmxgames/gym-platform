import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Result = { data?: unknown; error?: unknown };

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
  redirect: vi.fn(),
  revalidatePath: vi.fn(),
  library: { data: [] as unknown, error: null as unknown },
  tables: [] as string[],
  orders: [] as unknown[][],
}));

// A fake client that answers the library query and records everything else
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    rpc: mocks.rpc,
    from: (table: string) => {
      mocks.tables.push(table);
      const result: Result = mocks.library;
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "limit"]) builder[method] = () => builder;
      builder.order = (...args: unknown[]) => (mocks.orders.push(args), builder);
      builder.then = (resolve: (value: Result) => unknown) => resolve({ data: null, error: null, ...result });
      return builder;
    },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { exerciseRefs, matchExercises, parseRoutineText } from "@gym/shared";
import { toCatalog } from "@/lib/import-catalog";
import { importProgramAction } from "./program-import";

const fixture = readFileSync(join(import.meta.dirname, "..", "..", "..", "..", "..", "docs", "examples", "routine-import.example.json"), "utf8");

const user = "00000000-0000-4000-8000-0000000000a1";
const created = "00000000-0000-4000-8000-0000000000c3";
const foreignExercise = "00000000-0000-4000-8000-0000000000f9";

const row = (n: number, slug: string, names: string[], createdBy: string | null = null) => ({
  id: `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`,
  slug,
  created_by: createdBy,
  exercise_translations: names.map((name, i) => ({ locale: i === 0 ? "en" : "es", name })),
});
const library = [
  row(1, "back-squat", ["Back squat", "Sentadilla trasera"]),
  row(2, "trap-bar-deadlift", ["Trap bar deadlift"]),
  row(3, "incline-bench-press", ["Incline bench press"]),
  row(4, "pull-up", ["Pull-up"]),
  row(5, "box-jump", ["Box jump"]),
  row(6, "bulgarian-split-squat", ["Bulgarian split squat"]),
  row(7, "pallof-press", ["Pallof press"]),
  row(8, "side-plank", ["Side plank"]),
  row(9, "sled-push", ["Sled push"]),
  row(10, "barbell-row", ["Barbell row"]),
  row(11, "lat-pulldown", ["Lat pulldown"]),
  row(12, "face-pull", ["Face pull"]),
  row(13, "farmer-walk", ["Farmer walk"]),
  row(14, "dead-bug", ["Dead bug"]),
  row(15, "sprint-30m", ["Sprint 30 m"]),
  row(16, "romanian-deadlift", ["Romanian deadlift"]),
  row(17, "hip-thrust", ["Hip thrust"]),
  row(18, "walking-lunge", ["Walking lunge"]),
  row(19, "standing-calf-raise", ["Standing calf raise"]),
  row(20, "overhead-press", ["Overhead press"]),
  row(21, "suitcase-carry", ["Suitcase carry"]),
  row(22, "leg-press", ["Leg press"]),
];

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

/** The decisions that create every exercise the fixture uses that is not in the test library */
const createAll = () => {
  const parsed = parseRoutineText(fixture, "en");
  if (!parsed.ok) throw new Error("the fixture must parse");
  const catalog = toCatalog(library, user);
  const { unknown } = matchExercises(exerciseRefs(parsed.doc), catalog);
  return Object.fromEntries(unknown.map((entry) => [entry.key, { action: "create" }]));
};

beforeEach(() => {
  mocks.tables.length = 0;
  mocks.orders.length = 0;
  mocks.library.data = library;
  mocks.library.error = null;
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } }, error: null });
  mocks.rpc.mockReset().mockResolvedValue({ data: created, error: null });
  mocks.redirect.mockReset();
  mocks.revalidatePath.mockReset();
});

/** A small valid file that uses one library exercise and one unknown name */
const small = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    version: 1,
    name: "Small",
    weeks: 1,
    sessions: [{ weekday: 1, title: "Day", sections: [{ label: "Main", kind: "strength", exercises: [{ exercise: "back-squat", loadType: "percent_1rm", fixed: { sets: 3, reps: 5, percent1rm: 70 } }, { name: "Mystery lift", fixed: { text: "5 min" } }] }] }],
    progressions: {},
    ...extra,
  });

describe("importProgramAction", () => {
  it("rejects a missing, empty or oversized file before reading anything", async () => {
    expect(await importProgramAction({}, form({}))).toEqual({ error: "invalid_input" });
    expect(await importProgramAction({}, form({ file: "" }))).toEqual({ error: "invalid_input" });
    expect(await importProgramAction({}, form({ file: "x".repeat(200_001) }))).toEqual({ error: "invalid_input" });
    expect(await importProgramAction({}, form({ file: small(), decisions: "not json" }))).toEqual({ error: "invalid_input" });
    expect(await importProgramAction({}, form({ file: small(), decisions: JSON.stringify({ k: { action: "use", exerciseId: "not-a-uuid" } }) }))).toEqual({ error: "invalid_input" });
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("sends a person who is not signed in to the login and touches nothing", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await importProgramAction({}, form({ file: small(), decisions: "{}" }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
    expect(mocks.tables).toEqual([]);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("reads the file again on the server and refuses one with problems", async () => {
    const result = await importProgramAction({}, form({ file: small({ weeks: "one" }), decisions: "{}" }));
    expect(result).toEqual({ error: "invalid_file" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("does not save while an exercise has no answer, and never invents it", async () => {
    const result = await importProgramAction({}, form({ file: small(), decisions: "{}" }));
    expect(result).toEqual({ error: "unresolved" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("refuses an answer that points to an exercise the person cannot see", async () => {
    const decisions = { "name:mystery lift": { action: "use", exerciseId: foreignExercise } };
    expect(await importProgramAction({}, form({ file: small(), decisions: JSON.stringify(decisions) }))).toEqual({ error: "unresolved" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("ignores decisions that name keys of the object prototype", async () => {
    const decisions = '{"__proto__":{"action":"create"},"constructor":{"action":"create"}}';
    expect(await importProgramAction({}, form({ file: small(), decisions }))).toEqual({ error: "unresolved" });
  });

  it("saves through create_program with the session, as a plan that carries no owner, origin or status", async () => {
    const decisions = { "name:mystery lift": { action: "create" } };
    const result = await importProgramAction({}, form({ file: small(), decisions: JSON.stringify(decisions) }));
    expect(result).toEqual({});
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    const [name, args] = mocks.rpc.mock.calls[0] as [string, { p_name: string; p_goal: string | null; p_plan: Record<string, unknown> }];
    expect(name).toBe("create_program");
    expect(Object.keys(args).sort()).toEqual(["p_goal", "p_name", "p_plan"]);
    expect(args.p_name).toBe("Small");
    expect(JSON.stringify(args)).not.toMatch(/user_id|origin|created_by|"status"|draft|is_public/);
    expect(args.p_plan.new_exercises).toEqual([{ key: "name:mystery lift", slug: "mystery-lift", category: "strength", name_es: "Mystery lift", name_en: "Mystery lift" }]);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/programs/${created}`, locale: "en" });
  });

  it("matches the exercises of the library by slug and by name without asking", async () => {
    await importProgramAction({}, form({ file: small(), decisions: JSON.stringify({ "name:mystery lift": { action: "use", exerciseId: library[3]!.id } }) }));
    const plan = (mocks.rpc.mock.calls[0] as [string, { p_plan: { new_exercises?: unknown; weeks: { workouts: { sections: { exercises: Record<string, unknown>[] }[] }[] }[] } }])[1].p_plan;
    expect(plan.new_exercises).toBeUndefined();
    const lines = plan.weeks[0]!.workouts[0]!.sections[0]!.exercises;
    expect(lines[0]).toMatchObject({ exercise_id: library[0]!.id, load_type: "percent_1rm", percent_1rm: 70 });
    expect(lines[1]).toMatchObject({ exercise_id: library[3]!.id, prescription_text: "5 min" });
  });

  it("saves the whole fictional fixture in one call when every missing exercise is created, and not before", async () => {
    expect(await importProgramAction({}, form({ file: fixture, decisions: "{}" }))).toEqual({ error: "unresolved" });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(await importProgramAction({}, form({ file: fixture, decisions: JSON.stringify(createAll()) }))).toEqual({});
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    const plan = (mocks.rpc.mock.calls[0] as [string, { p_plan: { weeks: unknown[]; new_exercises: unknown[] } }])[1].p_plan;
    expect(plan.weeks).toHaveLength(13);
    expect(plan.new_exercises.length).toBeGreaterThan(20);
  });

  it("reads the library in a fixed order and refuses when the read stopped at its limit", async () => {
    mocks.library.data = Array.from({ length: 1000 }, (_, i) => row(100 + i, `slug-${i}`, [`Exercise ${i}`]));
    const result = await importProgramAction({}, form({ file: small(), decisions: JSON.stringify({ "name:mystery lift": { action: "create" } }) }));
    expect(result).toEqual({ error: "catalog_too_large" });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.orders).toContainEqual(["slug"]);
  });

  it("maps the errors of the database to messages", async () => {
    const decisions = JSON.stringify({ "name:mystery lift": { action: "create" } });
    const cases: [{ code?: string; message?: string }, string][] = [
      [{ code: "23514", message: "limit_reached: too many rows in programs" }, "limit_reached"],
      [{ code: "23514", message: "new row violates check constraint" }, "value_out_of_range"],
      [{ code: "23514", message: "invalid_group: group A needs at least two lines" }, "invalid_group"],
      [{ code: "23505", message: "duplicate key" }, "conflict"],
      [{ code: "42501", message: "denied" }, "save_failed"],
      [{ code: "57014", message: "timeout" }, "unavailable"],
      [{ message: "fetch failed" }, "unavailable"],
    ];
    for (const [error, expected] of cases) {
      mocks.rpc.mockResolvedValueOnce({ data: null, error });
      expect(await importProgramAction({}, form({ file: small(), decisions }))).toEqual({ error: expected });
    }
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("answers unavailable when the call never gets an answer, and when the library cannot be read", async () => {
    const decisions = JSON.stringify({ "name:mystery lift": { action: "create" } });
    mocks.rpc.mockRejectedValueOnce(new Error("network"));
    expect(await importProgramAction({}, form({ file: small(), decisions }))).toEqual({ error: "unavailable" });
    mocks.library.error = { code: "57P01" };
    expect(await importProgramAction({}, form({ file: small(), decisions }))).toEqual({ error: "unavailable" });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });

  it("does not trust an answer that is not a program id", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: "not-a-uuid", error: null });
    const decisions = JSON.stringify({ "name:mystery lift": { action: "create" } });
    expect(await importProgramAction({}, form({ file: small(), decisions }))).toEqual({ error: "save_failed" });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});
