import { describe, expect, it } from "vitest";
import { lastWeightKey, readLastWeights } from "./last-weight";

// The last logged weight (issue 313). Fictitious data only. The fake client applies the filters it receives to rows that include
// those of another person, the way row level security shows a client to a coach with consent.

type Row = Record<string, unknown>;
type Client = Parameters<typeof readLastWeights>[0];

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [coach, client, squat, row] = [id(1), id(2), id(3), id(4)];

function fake(rows: Row[], answer?: (exerciseId: unknown) => { data?: unknown; error?: unknown } | undefined) {
  const queries: [string, ...unknown[]][][] = [];
  const supabase = {
    from(table: string) {
      const calls: [string, ...unknown[]][] = [["from", table]];
      queries.push(calls);
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "gt", "order", "limit"]) {
        builder[method] = (...args: unknown[]) => {
          calls.push([method, ...args]);
          return builder;
        };
      }
      builder.then = (resolve: (value: unknown) => unknown) => {
        const read = (source: Row, path: string) => path.split(".").reduce<unknown>((value, part) => (value as Row)[part], source);
        const forced = answer?.(calls.find((call) => call[0] === "eq" && call[1] === "exercise_id")?.[2]);
        if (forced) return resolve({ data: null, error: null, ...forced });
        const found = rows
          .filter((candidate) =>
            calls.every(([method, column, value]) => (method === "eq" ? read(candidate, String(column)) === value : method === "gt" ? Number(read(candidate, String(column))) > Number(value) : true)),
          )
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
        return resolve({ data: found.slice(0, 1), error: null });
      };
      return builder;
    },
  } as unknown as Client;
  return { supabase, queries };
}

const set = (owner: string, load: number, createdAt: string, overrides: Row = {}): Row => ({
  exercise_id: squat,
  measure: "reps",
  load_rule: "total",
  completed: true,
  load_kg: load,
  bar_id: null,
  bar_kg: null,
  entered_value: load,
  entered_unit: "kg",
  created_at: createdAt,
  workout_logs: { user_id: owner, performed_on: createdAt.slice(0, 10) },
  ...overrides,
});

const key = { exerciseId: squat, measure: "reps", loadRule: "total" } as const;

describe("the last logged weight", () => {
  it("never gives the weight of another person, also when row level security lets the reader see it, as for a coach", async () => {
    const { supabase, queries } = fake([set(coach, 40, "2026-11-01T10:00:00Z"), set(client, 180, "2026-11-20T10:00:00Z")]);
    const result = await readLastWeights(supabase, coach, [key]);
    expect(result.get(lastWeightKey(key))).toMatchObject({ status: "found", day: "2026-11-01", load: { loadKg: 40 } });
    expect(queries[0]).toContainEqual(["eq", "workout_logs.user_id", coach]);
    // Without the inner join the filter on the owner would not remove any row
    expect(String(queries[0]![1]![1])).toContain("workout_logs!inner(");
  });

  it("finds nothing for a coach with no sets of their own, whatever the client logged", async () => {
    const { supabase } = fake([set(client, 180, "2026-11-20T10:00:00Z")]);
    expect((await readLastWeights(supabase, coach, [key])).get(lastWeightKey(key))).toEqual({ status: "none" });
  });

  it("takes the most recent set of the same exercise, measure and load rule, with a load", async () => {
    const { supabase } = fake([
      set(coach, 20, "2026-11-01T10:00:00Z"),
      set(coach, 22.5, "2026-11-02T10:00:00Z"),
      set(coach, 50, "2026-11-03T10:00:00Z", { exercise_id: row }),
      set(coach, 60, "2026-11-04T10:00:00Z", { measure: "seconds" }),
      set(coach, 70, "2026-11-05T10:00:00Z", { load_rule: "per_dumbbell" }),
      set(coach, 80, "2026-11-06T10:00:00Z", { load_rule: null }),
      set(coach, 90, "2026-11-07T10:00:00Z", { completed: false }),
      set(coach, 0, "2026-11-08T10:00:00Z"),
    ]);
    expect((await readLastWeights(supabase, coach, [key])).get(lastWeightKey(key))).toMatchObject({ load: { loadKg: 22.5 } });
  });

  it("asks once for each different exercise, measure and load rule, and for one row", async () => {
    const { supabase, queries } = fake([]);
    await readLastWeights(supabase, coach, [key, key, { ...key, loadRule: "per_dumbbell" }, { ...key, measure: "seconds" }]);
    expect(queries).toHaveLength(3);
    for (const calls of queries) {
      expect(calls).toContainEqual(["limit", 1]);
      expect(calls).toContainEqual(["eq", "workout_logs.user_id", coach]);
    }
  });

  it("reads nothing when there is no line", async () => {
    const { supabase, queries } = fake([]);
    expect((await readLastWeights(supabase, coach, [])).size).toBe(0);
    expect(queries).toHaveLength(0);
  });

  it("says a failed read is unavailable, never no history, and only for its own key", async () => {
    const other = { ...key, exerciseId: row };
    const { supabase } = fake([set(coach, 40, "2026-11-01T10:00:00Z")], (exerciseId) => (exerciseId === row ? { error: { code: "57P01" } } : undefined));
    const result = await readLastWeights(supabase, coach, [key, other]);
    expect(result.get(lastWeightKey(other))).toEqual({ status: "unavailable" });
    expect(result.get(lastWeightKey(key))).toMatchObject({ status: "found" });
  });

  it("says a row that does not fit the expected shape, or no data at all, is unavailable", async () => {
    for (const data of [[{ load_kg: "heavy" }], null]) {
      const { supabase } = fake([], () => ({ data }));
      expect((await readLastWeights(supabase, coach, [key])).get(lastWeightKey(key))).toEqual({ status: "unavailable" });
    }
  });
});
