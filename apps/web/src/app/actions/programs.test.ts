import type * as SharedModule from "@gym/shared";
import { buildProgramPlan, planSlugs } from "@gym/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Result = { data?: unknown; error?: unknown };
type Call = { method: string; args: unknown[] };
type Recorded = { table: string; calls: Call[] };

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
  redirect: vi.fn(),
  revalidatePath: vi.fn(),
  corrupt: false,
  queues: new Map<string, Result[]>(),
  recorded: [] as { table: string; calls: { method: string; args: unknown[] }[] }[],
}));

// A fake client that records every call and answers from queues
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    rpc: mocks.rpc,
    from: (table: string) => {
      const entry: Recorded = { table, calls: [] };
      mocks.recorded.push(entry);
      const result = mocks.queues.get(table)?.shift() ?? {};
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "insert", "update", "delete", "eq", "in", "order", "limit", "single", "maybeSingle"]) {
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
// Lets a test make the template produce a line over the ceiling of its measure
vi.mock("@gym/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof SharedModule>();
  return {
    ...actual,
    buildProgramPlan: (...args: Parameters<typeof actual.buildProgramPlan>) => {
      const plan = actual.buildProgramPlan(...args);
      if (mocks.corrupt) plan.weeks[0]!.workouts[0]!.sections[1]!.exercises[0]!.repsMax = 3000;
      return plan;
    },
  };
});
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { createProgramAction, deleteProgramAction } from "./programs";

const user = "00000000-0000-4000-8000-0000000000a1";
const other = "00000000-0000-4000-8000-0000000000b2";
const created = "00000000-0000-4000-8000-0000000000c3";

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

const library = () =>
  planSlugs(buildProgramPlan("full_body_3", "es")).map((slug, index) => ({
    id: `00000000-0000-4000-9000-${String(index).padStart(12, "0")}`,
    slug,
  }));

beforeEach(() => {
  mocks.recorded.length = 0;
  mocks.queues.clear();
  mocks.corrupt = false;
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } }, error: null });
  mocks.rpc.mockReset().mockResolvedValue({ data: created, error: null });
  mocks.redirect.mockReset();
  mocks.revalidatePath.mockReset();
});

describe("createProgramAction", () => {
  it("rejects invalid input before touching the database", async () => {
    for (const fields of [
      { name: "  ", template: "blank" },
      { name: "ok", template: "other" },
      { name: "x".repeat(121), template: "blank" },
    ]) {
      expect(await createProgramAction({}, form(fields))).toEqual({ error: "invalid_input" });
    }
    expect(mocks.recorded).toHaveLength(0);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("sends a person who is not signed in to the login", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await createProgramAction({}, form({ name: "Plan", template: "blank" }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("sends only the name, the goal and the plan, never an owner or an origin, and ignores forged fields", async () => {
    await createProgramAction({}, form({ name: " Plan ", goal: "", template: "blank", userId: other, origin: "coach", createdBy: other }));
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    const [name, args] = mocks.rpc.mock.calls[0] as [string, Record<string, unknown>];
    expect(name).toBe("create_program");
    expect(Object.keys(args).sort()).toEqual(["p_goal", "p_name", "p_plan"]);
    expect(args.p_name).toBe("Plan");
    expect(args.p_goal).toBeNull();
    expect(JSON.stringify(args)).not.toContain(other);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/programs/${created}`, locale: "es" });
  });

  it("sends the template with the library id of every line, in one call", async () => {
    mocks.queues.set("exercises", [{ data: library() }]);
    await createProgramAction({}, form({ name: "Plan", template: "full_body_3" }));
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    const plan = (mocks.rpc.mock.calls[0]?.[1] as { p_plan: { weeks: { workouts: { sections: { exercises: { exercise_id: string }[] }[] }[] }[] } }).p_plan;
    expect(plan.weeks).toHaveLength(4);
    const ids = new Set(library().map((row) => row.id));
    const lines = plan.weeks.flatMap((week) => week.workouts.flatMap((workout) => workout.sections.flatMap((section) => section.exercises)));
    expect(lines.length).toBeGreaterThan(40);
    expect(lines.every((line) => ids.has(line.exercise_id))).toBe(true);
  });

  it("sends the measure, the side, the load rule and the core level of the conditioning template", async () => {
    const slugs = planSlugs(buildProgramPlan("conditioning_2", "es"));
    mocks.queues.set("exercises", [{ data: slugs.map((slug, index) => ({ id: `00000000-0000-4000-9000-${String(index).padStart(12, "0")}`, slug })) }]);
    await createProgramAction({}, form({ name: "Plan", template: "conditioning_2" }));
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    type Line = { measure?: string; per_side?: boolean; load_rule?: string; reps_min: number };
    const plan = (mocks.rpc.mock.calls[0]?.[1] as { p_plan: { weeks: { core_level?: number; workouts: { sections: { exercises: Line[] }[] }[] }[] } }).p_plan;
    expect(plan.weeks.map((week) => week.core_level)).toEqual([1, 2]);
    const lines = plan.weeks.flatMap((week) => week.workouts.flatMap((workout) => workout.sections.flatMap((section) => section.exercises)));
    expect(lines.some((line) => line.measure === "seconds")).toBe(true);
    expect(lines.some((line) => line.measure === "meters")).toBe(true);
    expect(lines.some((line) => line.per_side === true)).toBe(true);
    expect(lines.some((line) => line.load_rule === "per_dumbbell")).toBe(true);
  });

  it("ignores measure fields forged in the form", async () => {
    await createProgramAction({}, form({ name: "Plan", template: "blank", measure: "meters", repsMax: "99999", core_level: "99", p_plan: "{}" }));
    const args = mocks.rpc.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(args.p_plan).toEqual({ phases: [], weeks: [] });
  });

  it("asks only for public exercises of the library", async () => {
    mocks.queues.set("exercises", [{ data: library() }]);
    await createProgramAction({}, form({ name: "Plan", template: "full_body_3" }));
    const calls = mocks.recorded[0]?.calls ?? [];
    expect(calls.find((call) => call.method === "eq")?.args).toEqual(["is_public", true]);
  });

  it("does not create anything when the library lacks an exercise of the template", async () => {
    mocks.queues.set("exercises", [{ data: library().slice(1) }]);
    expect(await createProgramAction({}, form({ name: "Plan", template: "full_body_3" }))).toEqual({ error: "template_unavailable" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("tells an outage, a limit and a rejected write apart", async () => {
    const fields = form({ name: "Plan", template: "blank" });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "57P01" } });
    expect(await createProgramAction({}, fields)).toEqual({ error: "unavailable" });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "" } });
    expect(await createProgramAction({}, fields)).toEqual({ error: "unavailable" });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "23514", message: "limit_reached: too many rows in programs" } });
    expect(await createProgramAction({}, fields)).toEqual({ error: "limit_reached" });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "23514", message: "limit_reached: plan too large" } });
    expect(await createProgramAction({}, fields)).toEqual({ error: "limit_reached" });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "23514", message: 'new row for relation "workout_exercises" violates check constraint "workout_exercises_rpe_range"' } });
    expect(await createProgramAction({}, fields)).toEqual({ error: "value_out_of_range" });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "23514", message: "invalid plan" } });
    expect(await createProgramAction({}, fields)).toEqual({ error: "value_out_of_range" });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "23514" } });
    expect(await createProgramAction({}, fields)).toEqual({ error: "value_out_of_range" });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "limit_reached: not a cap code" } });
    expect(await createProgramAction({}, fields)).toEqual({ error: "save_failed" });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    expect(await createProgramAction({}, fields)).toEqual({ error: "save_failed" });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("reports an outage when the call throws, without a redirect", async () => {
    mocks.rpc.mockRejectedValueOnce(new Error("network"));
    expect(await createProgramAction({}, form({ name: "Plan", template: "blank" }))).toEqual({ error: "unavailable" });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("answers save_failed, not unavailable, and sends nothing when the plan fails validation", async () => {
    mocks.corrupt = true;
    const slugs = planSlugs(buildProgramPlan("full_body_3", "es"));
    mocks.queues.set("exercises", [{ data: slugs.map((slug, index) => ({ id: `00000000-0000-4000-9000-${String(index).padStart(12, "0")}`, slug })) }]);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await createProgramAction({}, form({ name: "Plan", template: "full_body_3" }))).toEqual({ error: "save_failed" });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("does not redirect to an answer that is not an id", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: "nope", error: null });
    expect(await createProgramAction({}, form({ name: "Plan", template: "blank" }))).toEqual({ error: "save_failed" });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});

describe("deleteProgramAction", () => {
  it("removes only a program of the signed in person", async () => {
    mocks.queues.set("programs", [{ data: [{ id: other }] }]);
    await deleteProgramAction(form({ programId: other }));
    const calls = mocks.recorded[0]?.calls ?? [];
    expect(calls.find((call) => call.method === "eq" && call.args[0] === "user_id")?.args[1]).toBe(user);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/programs", locale: "es" });
  });

  it("reports when nothing was removed, for example a program of someone else", async () => {
    mocks.queues.set("programs", [{ data: [] }]);
    await deleteProgramAction(form({ programId: other }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/programs?error=delete_failed", locale: "es" });
  });

  it("ignores an id that is not a uuid", async () => {
    await deleteProgramAction(form({ programId: "1; drop table" }));
    expect(mocks.recorded).toHaveLength(0);
  });
});
