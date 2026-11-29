import { beforeEach, describe, expect, it, vi } from "vitest";

// The exercise page reads only the performed sets of the signed in person, through their own session. A failed
// query stops the page, it never shows an empty history.

type Call = { method: string; args: unknown[] };

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  redirect: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  results: new Map<string, { data?: unknown; error?: unknown; count?: number }[]>(),
  recorded: [] as { table: string; calls: Call[] }[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    from: (table: string) => {
      const calls: Call[] = [];
      mocks.recorded.push({ table, calls });
      const result = mocks.results.get(table)?.shift() ?? { data: [] };
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "neq", "gte", "lte", "not", "in", "order", "limit", "range", "maybeSingle"]) {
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
  getTranslations: async () => (key: string, values?: Record<string, unknown>) => (values ? `${key}${JSON.stringify(values)}` : key),
}));
vi.mock("@/components/history-variant", () => ({ HistoryVariant: () => null }));

import ExerciseProgressPage from "./[exerciseId]/page";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const user = id(1);
const squat = id(7);
const row = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: id(100 + n),
  exercise_id: squat,
  measure: "reps",
  set_number: n,
  reps: 5,
  load_kg: 100,
  entered_value: 100,
  entered_unit: "kg",
  rpe: null,
  created_at: `2026-11-0${n}T10:00:00Z`,
  workout_logs: { performed_on: `2026-11-0${n}` },
  load_rule: "total",
  per_side: false,
  ...overrides,
});
const exercise = { id: squat, slug: "back-squat", category: "strength", default_bar_id: null, exercise_translations: [{ locale: "en", name: "Back squat" }] };
const profile = (unit: string) => ({ display_name: null, locale: "en", weight_unit: unit, distance_unit: "km", timezone: "UTC" });

const callsOf = (table: string, method: string) => mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls.filter((call) => call.method === method).map((call) => call.args));

const detail = (exerciseId = squat) => ExerciseProgressPage({ params: Promise.resolve({ locale: "en", exerciseId }) });

beforeEach(() => {
  mocks.recorded.length = 0;
  mocks.results.clear();
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } } });
  mocks.redirect.mockReset();
  mocks.notFound.mockClear();
});

describe("exercise history page", () => {
  function arrange(options: { sets?: unknown[]; unit?: string; exerciseData?: unknown } = {}) {
    const sets = options.sets ?? [row(1), row(2)];
    mocks.results.set("set_logs", [{ data: sets, count: sets.length }]);
    mocks.results.set("exercises", [{ data: options.exerciseData === undefined ? exercise : options.exerciseData }]);
    mocks.results.set("profiles", [{ data: profile(options.unit ?? "kg") }]);
  }

  it("asks for the sets of this exercise and the own person, never by the address alone", async () => {
    arrange();
    await detail();
    expect(callsOf("set_logs", "eq")).toEqual(expect.arrayContaining([["exercise_id", squat], ["workout_logs.user_id", user], ["completed", true]]));
    expect(callsOf("profiles", "eq")).toContainEqual(["id", user]);
  });

  it("reads performed data only: no program table is touched", async () => {
    arrange();
    await detail();
    const tables = mocks.recorded.map((entry) => entry.table);
    expect(tables.sort()).toEqual(["exercises", "profiles", "set_logs"]);
    const select = callsOf("set_logs", "select")[0]?.[0] as string;
    expect(select).not.toMatch(/percent_1rm|fixed_kg|reps_min|reps_max|target_rpe/);
  });

  it("builds a variant per way of reading the sets and passes the unit of the person", async () => {
    arrange({ unit: "lb", sets: [row(1), row(2, { measure: "seconds", reps: 45, load_kg: null }), row(3, { load_rule: "per_dumbbell", per_side: true })] });
    const element = (await detail()) as unknown as { props: { children: unknown } };
    const text = JSON.stringify(element);
    expect(text).toContain('unitNote{\\"unit\\":\\"lb\\"}');
    expect(text.match(/"variant":/g)).toHaveLength(3);
    expect(text).toContain('"unit":"lb"');
  });

  it("stops the page when the profile row is missing or unreadable, it never falls back to kilograms", async () => {
    arrange();
    mocks.results.set("profiles", [{ data: null }]);
    await expect(detail()).rejects.toThrow("progress unavailable");
    arrange();
    mocks.results.set("profiles", [{ data: { weight_unit: "stone" } }]);
    await expect(detail()).rejects.toThrow("progress unavailable");
  });

  it("says there are no sets for an exercise never performed", async () => {
    arrange({ sets: [] });
    expect(JSON.stringify(await detail())).toContain("emptyExercise");
  });

  it("answers 404 for an address that is not an id or an exercise that is not visible", async () => {
    await expect(detail("not-an-id")).rejects.toThrow("NEXT_NOT_FOUND");
    arrange({ exerciseData: null });
    await expect(detail()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it.each(["set_logs", "exercises", "profiles"])("stops the page when the %s query fails", async (table) => {
    arrange();
    mocks.results.set(table, [{ data: null, error: { message: "down" } }]);
    await expect(detail()).rejects.toThrow("progress unavailable");
    expect(mocks.notFound).not.toHaveBeenCalled();
  });

  it("stops the page when a set has an unexpected shape instead of charting a wrong number", async () => {
    arrange({ sets: [row(1, { measure: "furlongs" })] });
    await expect(detail()).rejects.toThrow();
  });

  it("sends a signed out visitor to log in without querying", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    expect(await detail()).toBeNull();
    expect(mocks.recorded).toHaveLength(0);
  });

  // The API answers at most 1000 rows, whatever is asked for
  const many = (length: number) => Array.from({ length }, (_, n) => row(1, { id: id(1000 + n) }));
  const pagesOf = (sets: unknown[], count: number) => Array.from({ length: Math.ceil(sets.length / 1000) }, (_, n) => ({ data: sets.slice(n * 1000, (n + 1) * 1000), ...(n === 0 ? { count } : {}) }));

  it("reads a history of more rows than one response holds, in a unique order", async () => {
    arrange();
    mocks.results.set("set_logs", pagesOf(many(2300), 2300));
    expect(JSON.stringify(await detail())).not.toContain("truncated");
    expect(callsOf("set_logs", "range")).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    // The count is asked once, and every page keeps the filters of the owner and of the completed sets
    expect(callsOf("set_logs", "select").map((args) => args[1])).toEqual([{ count: "exact" }, undefined, undefined]);
    for (const filter of [["exercise_id", squat], ["workout_logs.user_id", user], ["completed", true]]) {
      expect(callsOf("set_logs", "eq").filter((args) => args[0] === filter[0])).toEqual([filter, filter, filter]);
    }
    expect(callsOf("set_logs", "order").slice(0, 3).map((args) => args[0])).toEqual(["workout_logs(performed_on)", "created_at", "id"]);
  });

  it("notes when the history was cut at the limit, with the number of sets shown", async () => {
    arrange();
    mocks.results.set("set_logs", pagesOf(many(5000), 6200));
    expect(JSON.stringify(await detail())).toContain('truncated{\\"limit\\":5000}');
    expect(callsOf("set_logs", "range")).toHaveLength(5);
  });

  it("stops the page when a later page fails, it never shows part of the history as all of it", async () => {
    arrange();
    mocks.results.set("set_logs", [{ data: many(1000), count: 1500 }, { data: null, error: { message: "down" } }]);
    await expect(detail()).rejects.toThrow("progress unavailable");
  });
});
