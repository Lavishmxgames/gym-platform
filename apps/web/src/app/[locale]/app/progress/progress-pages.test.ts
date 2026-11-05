import { beforeEach, describe, expect, it, vi } from "vitest";

// The history pages read only the performed sets of the signed in person, through their own session. A failed
// query stops the page, it never shows an empty history.

type Call = { method: string; args: unknown[] };

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  redirect: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  results: new Map<string, { data?: unknown; error?: unknown }[]>(),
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
      for (const method of ["select", "eq", "in", "order", "limit", "maybeSingle"]) {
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
  setRequestLocale: () => undefined,
  getTranslations: async () => (key: string, values?: Record<string, unknown>) => (values ? `${key}${JSON.stringify(values)}` : key),
}));
vi.mock("@/components/history-variant", () => ({ HistoryVariant: () => null }));

import ExerciseProgressPage from "./[exerciseId]/page";
import ProgressPage from "./page";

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
  workout_exercises: null,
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

describe("progress list", () => {
  const list = () => ProgressPage({ params: Promise.resolve({ locale: "en" }) });

  it("asks for the sets of the own person only, completed ones", async () => {
    mocks.results.set("set_logs", [{ data: [] }]);
    await list();
    expect(callsOf("set_logs", "eq")).toEqual(expect.arrayContaining([["workout_logs.user_id", user], ["completed", true]]));
  });

  it("lists the exercises done with their sets, newest first", async () => {
    const press = id(8);
    mocks.results.set("set_logs", [
      { data: [{ exercise_id: squat, workout_logs: { performed_on: "2026-11-01" } }, { exercise_id: squat, workout_logs: { performed_on: "2026-11-03" } }, { exercise_id: press, workout_logs: { performed_on: "2026-11-05" } }] },
    ]);
    mocks.results.set("exercises", [{ data: [exercise, { ...exercise, id: press, slug: "press", exercise_translations: [{ locale: "en", name: "Press" }] }, { ...exercise, id: id(9), slug: "never-done" }] }]);
    const html = JSON.stringify(await list());
    expect(html.indexOf("Press")).toBeGreaterThan(-1);
    expect(html.indexOf("Press")).toBeLessThan(html.indexOf("Back squat"));
    expect(html).toContain('setCount{\\"count\\":2}');
    expect(html).not.toContain("never-done");
    expect(html).toContain(`/app/progress/${squat}`);
  });

  it("says there is nothing yet when the person has no sets", async () => {
    expect(JSON.stringify(await list())).toContain("empty");
  });

  it("stops the page when a query fails, it never shows an empty list", async () => {
    mocks.results.set("set_logs", [{ data: null, error: { message: "down" } }]);
    await expect(list()).rejects.toThrow("progress unavailable");
  });

  it("stops the page when the exercises query fails", async () => {
    mocks.results.set("exercises", [{ data: null, error: { message: "down" } }]);
    await expect(list()).rejects.toThrow("progress unavailable");
  });

  it("stops the page when a row has an unexpected shape", async () => {
    mocks.results.set("set_logs", [{ data: [{ exercise_id: "nope" }] }]);
    await expect(list()).rejects.toThrow();
  });

  it("sends a signed out visitor to log in", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    expect(await list()).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
    expect(mocks.recorded).toHaveLength(0);
  });

  it("notes when the history was cut at the limit", async () => {
    mocks.results.set("set_logs", [{ data: Array.from({ length: 5000 }, () => ({ exercise_id: squat, workout_logs: { performed_on: "2026-11-01" } })) }]);
    mocks.results.set("exercises", [{ data: [exercise] }]);
    expect(JSON.stringify(await list())).toContain("truncated");
  });
});

describe("exercise history page", () => {
  function arrange(options: { sets?: unknown[]; unit?: string; exerciseData?: unknown } = {}) {
    mocks.results.set("set_logs", [{ data: options.sets ?? [row(1), row(2)] }]);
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
    arrange({ unit: "lb", sets: [row(1), row(2, { measure: "seconds", reps: 45, load_kg: null }), row(3, { workout_exercises: { load_rule: "per_dumbbell", per_side: true } })] });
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

  it("notes when the history was cut at the limit", async () => {
    arrange({ sets: Array.from({ length: 5000 }, (_, n) => row(1, { id: id(1000 + n) })) });
    expect(JSON.stringify(await detail())).toContain("truncated");
  });
});
