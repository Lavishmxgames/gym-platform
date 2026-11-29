import { beforeEach, describe, expect, it, vi } from "vitest";

// The list of workouts reads the latest ones and, on its own, the open one: dated in the past it can be older than all of them
// (issue 325). Fictitious data only.

type Call = { method: string; args: unknown[] };

const mocks = vi.hoisted(() => ({
  results: [] as { data?: unknown; error?: unknown }[],
  recorded: [] as { method: string; args: unknown[] }[][],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "00000000-0000-4000-8000-0000000000a1" } } }) },
    from: () => {
      const calls: Call[] = [];
      mocks.recorded.push(calls);
      const result = mocks.results.shift() ?? { data: [] };
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "is", "order", "limit"]) {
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
vi.mock("@/lib/consent-gate", () => ({ requireConsent: async () => undefined }));
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn(), Link: "a" }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@/app/actions/workouts", () => ({ startWorkoutAction: () => undefined }));

import LogPage from "./page";

const user = "00000000-0000-4000-8000-0000000000a1";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const row = (n: number, day: string, endedAt: string | null = `${day}T11:00:00Z`) => ({ id: id(n), workout_id: null, performed_on: day, started_at: `${day}T10:00:00Z`, ended_at: endedAt, set_logs: [] });
const render = async () => JSON.stringify(await LogPage({ params: Promise.resolve({ locale: "en" }), searchParams: Promise.resolve({}) }));
const links = (html: string) => [...html.matchAll(/\/app\/log\/([0-9a-f-]{36})/g)].map((match) => match[1]);

beforeEach(() => {
  mocks.results.length = 0;
  mocks.recorded.length = 0;
});

describe("the list of workouts", () => {
  it("shows an open log older than the latest 20, first, read with its own query of the own person", async () => {
    mocks.results.push({ data: [row(1, "2026-11-20"), row(2, "2026-11-19")] }, { data: [row(9, "2026-09-01", null)] });
    const html = await render();
    expect(links(html)).toEqual([id(9), id(1), id(2)]);
    expect(html).toContain("inProgress");
    const open = mocks.recorded[1]!;
    expect(open).toContainEqual({ method: "eq", args: ["user_id", user] });
    expect(open).toContainEqual({ method: "is", args: ["ended_at", null] });
    expect(mocks.recorded[0]).toContainEqual({ method: "limit", args: [20] });
  });

  it("lists an open log that is among the latest ones once, in its place", async () => {
    const open = row(2, "2026-11-19", null);
    mocks.results.push({ data: [row(1, "2026-11-20"), open] }, { data: [open] });
    expect(links(await render())).toEqual([id(1), id(2)]);
  });

  it("stops when either read fails, never an incomplete list", async () => {
    for (const results of [[{ error: { code: "57P01" } }, { data: [] }], [{ data: [] }, { error: { code: "57P01" } }]]) {
      mocks.results.push(...results);
      await expect(render()).rejects.toThrow("workout list unavailable");
    }
  });
});
