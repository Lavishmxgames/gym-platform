import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabase, type Call, type Result } from "@/test-supabase";

// SQL injection review (issue 35). The server actions reach PostgreSQL only through the Supabase client (PostgREST), which sends every value as a
// parameter. This file calls each action that stores free text with hostile text and proves two things about what the client receives:
//   1. the text arrives whole and unchanged, as a VALUE (an insert or update body, an rpc argument, the value of eq or ilike)
//   2. it never reaches a part that shapes the query: the table, the function name, a column, a select list, an order, a filter string
// Text the app refuses (a null byte, a very long text) must stop before the database: no call at all. The database side of the same
// review is packages/db/src/sql-injection.test.ts. Fictitious data only.

const mocks = vi.hoisted(() => ({
  client: null as unknown,
  redirect: vi.fn(),
  prefs: { status: "on", hideCalories: false, hideMacros: false } as { status: string; hideCalories: boolean; hideMacros: boolean },
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => mocks.client }));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/nutrition-preferences", () => ({ loadNutritionPreferences: async () => mocks.prefs }));

import { saveCheckInAction } from "./check-in";
import { createExerciseAction, updateExerciseAction } from "./exercises";
import { createFoodAction, updateFoodAction } from "./nutrition-foods";
import { createProgramAction } from "./programs";
import { saveLogEntryAction } from "./nutrition-log";
import { saveProfileAction } from "./profile";
import { importProgramAction } from "./program-import";

const ME = "11111111-1111-4111-8111-111111111111";
const FOOD = "33333333-3333-4333-8333-333333333333";
const EXERCISE = "55555555-5555-4555-8555-555555555555";
const PROGRAM = "66666666-6666-4666-8666-666666666666";
const CHECK_IN = "77777777-7777-4777-8777-777777777777";

/** Text that is valid for the app (one line, no control characters) and that breaks a query built by joining strings */
const HOSTILE = [
  "O'Brien",
  `say "hi"`,
  "'; DROP TABLE foods; --",
  "x' OR '1'='1",
  "a); DELETE FROM profiles; --",
  "/* c */ x */ y",
  "100% _any_ \\ back\\slash",
  "$$ $1 $tag$",
  "Ñandú 日本語 😀",
  "x,name.eq.other)",
];
/** Text the app refuses before it reaches the database */
const REFUSED: [string, string][] = [
  ["a null byte", "ab\u0000c'; DROP TABLE foods; --"],
  ["a very long text", "x".repeat(100_000)],
];

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const today = () => new Date().toISOString().slice(0, 10);
const setup = (results: Record<string, Result | Result[]> = {}) => {
  const supabase = makeSupabase(results, { id: ME });
  mocks.client = supabase.client;
  return supabase;
};

/** The parts of a call that shape the query. A person's text must never be in any of them */
const SHAPE = new Set(["select", "order", "or", "filter", "not", "match", "textSearch"]);
const isValueCall = (call: Call) => ["insert", "update", "upsert", "eq", "ilike", "in", "gte", "lte", "limit", "maybeSingle"].includes(call.method);

/** Every string anywhere inside a value, to look for the text */
const strings = (value: unknown): string[] =>
  typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(strings) : value && typeof value === "object" ? Object.entries(value).flatMap(([key, item]) => [key, ...strings(item)]) : [];

function expectOnlyValues(calls: Call[], text: string) {
  const marker = (candidate: string) => candidate.includes(text) || candidate.includes(text.replace(/[\\%_]/g, (char) => `\\${char}`));
  for (const call of calls) {
    // The table and the name of the function are fixed words of the code
    expect(call.table, "table").toMatch(/^[a-z][a-z0-9_]*$/);
    expect(call.method, "method").toMatch(/^[a-zA-Z_]+$/);
    if (SHAPE.has(call.method)) for (const arg of call.args) expect(strings(arg).some(marker), `${call.table}.${call.method} must not carry the text`).toBe(false);
    // The column of a filter is a fixed word, only the value after it can carry text
    if (["eq", "ilike", "in", "gte", "lte"].includes(call.method)) expect(call.args[0], `${call.table}.${call.method} column`).toMatch(/^[a-z][a-z0-9_]*$/);
    // The keys of a body are columns: none comes from the text
    if (["insert", "update", "upsert"].includes(call.method)) {
      const rows = (Array.isArray(call.args[0]) ? call.args[0] : [call.args[0]]) as Record<string, unknown>[];
      for (const row of rows) for (const key of Object.keys(row)) expect(key, "column").toMatch(/^[a-z][a-z0-9_]*$/);
    }
    // An rpc call has its arguments as an object of parameters: the names are fixed words
    if (call.table === "rpc") for (const key of Object.keys((call.args[0] ?? {}) as object)) expect(key, "parameter").toMatch(/^p_[a-z][a-z0-9_]*$/);
  }
  expect(calls.some((call) => isValueCall(call) || call.table === "rpc")).toBe(true);
}

type Case = { name: string; appRefuses?: boolean; run: (text: string) => Promise<unknown>; prepare: () => ReturnType<typeof setup>; carried: (supabase: ReturnType<typeof setup>, text: string) => boolean };

const nameOf = (supabase: ReturnType<typeof setup>, table: string, method: string) => supabase.on(table, method).flatMap((call) => strings(call.args[0]));
const rpcArgs = (supabase: ReturnType<typeof setup>, name: string) => supabase.on("rpc", name).flatMap((call) => strings(call.args[0]));

const exerciseForm = (text: string) => ({ nameEs: text, nameEn: text, descriptionEs: text, descriptionEn: text, category: "strength", equipment: "", defaultMeasure: "", defaultLoadRule: "" });

const cases: Case[] = [
  {
    name: "saveProfileAction (display name)",
    // The schema does not look at control characters, so a null byte reaches the database, which always refuses it (packages/db test). Only the length is checked here
    appRefuses: false,
    prepare: () => setup({ "profiles.update": { data: [{ id: ME }] } }),
    run: (text) => saveProfileAction({}, form({ displayName: text, locale: "es", weightUnit: "kg", distanceUnit: "km", timeZone: "Europe/Madrid" })),
    carried: (supabase, text) => nameOf(supabase, "profiles", "update").includes(text),
  },
  {
    name: "saveCheckInAction (notes)",
    prepare: () => setup({ "profiles.select": { data: { timezone: "UTC" } }, "rpc.save_check_in": { data: CHECK_IN } }),
    run: (text) => saveCheckInAction({}, form({ checkedOn: today(), sleepHours: "7", sleepQuality: "3", sessionEffort: "6", digestiveTolerance: "3", notes: text })),
    carried: (supabase, text) => rpcArgs(supabase, "save_check_in").includes(text),
  },
  {
    name: "createFoodAction (name and portion label)",
    prepare: () => setup({ "foods.insert": { data: [{ id: FOOD }] } }),
    run: (text) => createFoodAction({}, form({ name: text, kcal: "100", proteinG: "5", carbsG: "10", fatG: "1", portion_0_label: text, portion_0_grams: "30" })),
    carried: (supabase, text) => nameOf(supabase, "foods", "insert").includes(text) && nameOf(supabase, "food_portions", "insert").includes(text),
  },
  {
    name: "createFoodAction (duplicate name, the ilike lookup)",
    prepare: () => setup({ "foods.insert": { error: { code: "23505", message: "duplicate" } }, "foods.select": { data: [{ id: FOOD }] }, "food_portions.select": { data: [] } }),
    run: (text) => createFoodAction({}, form({ name: text, portion_0_label: "cup", portion_0_grams: "30" })),
    // The pattern of an ilike is the text with its wildcards escaped, so it is compared as plain text
    carried: (supabase, text) => supabase.on("foods", "ilike").some((call) => call.args[0] === "name" && call.args[1] === text.replace(/[\\%_]/g, (char) => `\\${char}`)),
  },
  {
    name: "updateFoodAction (name and portion label)",
    prepare: () => setup({ "rpc.update_food_with_portions": { data: FOOD } }),
    run: (text) => updateFoodAction({}, form({ foodId: FOOD, name: text, kcal: "100", proteinG: "5", carbsG: "10", fatG: "1", portion_0_label: text, portion_0_grams: "30" })),
    carried: (supabase, text) => rpcArgs(supabase, "update_food_with_portions").includes(text),
  },
  {
    name: "createProgramAction (name and goal)",
    appRefuses: false,
    prepare: () => setup({ "rpc.create_program": { data: PROGRAM } }),
    run: (text) => createProgramAction({}, form({ name: text, goal: text, template: "blank" })),
    carried: (supabase, text) => supabase.on("rpc", "create_program").some((call) => (call.args[0] as Record<string, unknown>).p_name === text && (call.args[0] as Record<string, unknown>).p_goal === text),
  },
  {
    name: "saveLogEntryAction (the name of a free text entry)",
    prepare: () => setup({ "profiles.select": { data: { timezone: "UTC" } }, "food_logs.insert": { data: null } }),
    run: (text) => saveLogEntryAction({}, form({ day: today(), meal: "breakfast", name: text, amount: "100", unit: "g" })),
    carried: (supabase, text) => nameOf(supabase, "food_logs", "insert").includes(text),
  },
  {
    name: "importProgramAction (name, goal, titles and labels of a file)",
    prepare: () => setup({ "exercises.select": { data: [{ id: EXERCISE, slug: "back-squat", created_by: null, exercise_translations: [{ locale: "en", name: "Back squat" }] }] }, "rpc.create_program": { data: PROGRAM } }),
    run: (text) =>
      importProgramAction({}, form({ file: JSON.stringify({ version: 1, name: text, goal: text, weeks: 1, phases: [{ name: text, kind: "strength", firstWeek: 1, lastWeek: 1 }], weekLabels: [null], weekNotes: [text], weekRunKm: [null], coreLevels: [null], progressions: {}, sessions: [{ weekday: 1, title: text, sections: [{ label: text, kind: "strength", exercises: [{ exercise: "back-squat", fixed: { sets: 3, reps: 5 }, cue: text }] }] }] }), decisions: "{}" })),
    carried: (supabase, text) => supabase.on("rpc", "create_program").some((call) => (call.args[0] as Record<string, unknown>).p_name === text && strings(call.args[0]).includes(text)),
  },
  {
    name: "createExerciseAction (names and descriptions)",
    prepare: () => setup({ "exercises.select": { data: [] }, "exercises.insert": { data: { id: EXERCISE } } }),
    run: (text) => createExerciseAction({}, form(exerciseForm(text))),
    carried: (supabase, text) => nameOf(supabase, "exercise_translations", "insert").includes(text),
  },
  {
    name: "updateExerciseAction (names and descriptions)",
    prepare: () => setup({ "exercises.select": { data: { id: EXERCISE } } }),
    run: (text) => updateExerciseAction({}, form({ exerciseId: EXERCISE, ...exerciseForm(text) })),
    carried: (supabase, text) => nameOf(supabase, "exercise_translations", "upsert").includes(text),
  },
];

beforeEach(() => {
  vi.stubEnv("NUTRITION_ENABLED", "true");
  mocks.redirect.mockReset();
  mocks.prefs = { status: "on", hideCalories: false, hideMacros: false };
});
afterEach(() => vi.unstubAllEnvs());

describe.each(cases)("$name", (entry) => {
  it.each(HOSTILE)("sends %j whole, as a value, and in no part of the query that shapes it", async (text) => {
    const supabase = entry.prepare();
    await entry.run(text);
    expect(entry.carried(supabase, text), "the text reached the database as a value").toBe(true);
    expectOnlyValues(supabase.calls, text);
  });

  it.each(REFUSED.filter(([label]) => entry.appRefuses !== false || label !== "a null byte"))("stops %s before the database", async (_label, text) => {
    const supabase = entry.prepare();
    const answer = await entry.run(text);
    expect(answer).toMatchObject({ error: expect.any(String) });
    expect(supabase.calls.filter((call) => call.method === "insert" || call.method === "update" || call.method === "upsert" || call.table === "rpc")).toEqual([]);
  });
});
