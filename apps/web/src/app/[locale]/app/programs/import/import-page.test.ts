import { beforeEach, describe, expect, it, vi } from "vitest";

// The import page reads with the session of the person and never relies on the proxy alone: without a session it reads nothing.

type Call = { method: string; args: unknown[] };

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  redirect: vi.fn(),
  results: new Map<string, { data?: unknown; error?: unknown }[]>(),
  recorded: [] as { table: string; calls: { method: string; args: unknown[] }[] }[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    from: (table: string) => {
      const calls: Call[] = [];
      mocks.recorded.push({ table, calls });
      const result = mocks.results.get(table)?.shift() ?? { data: [] };
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "neq", "in", "not", "order", "limit", "maybeSingle"]) {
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
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@/components/program-import", () => ({ ProgramImport: () => null }));

import ImportProgramPage from "./page";

const user = "00000000-0000-4000-8000-0000000000a1";
const open = () => ImportProgramPage({ params: Promise.resolve({ locale: "es" }) });
const eqCalls = (table: string) =>
  mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls.filter((call) => call.method === "eq").map((call) => call.args));

beforeEach(() => {
  mocks.recorded.length = 0;
  mocks.results.clear();
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } } });
  mocks.redirect.mockReset();
});

describe("import page", () => {
  it("sends a person who is not signed in to the login and reads nothing", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    await open();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.recorded).toHaveLength(0);
  });

  it("asks for the maxes and the profile of the signed in person only", async () => {
    await open();
    expect(eqCalls("one_rep_maxes")).toContainEqual(["user_id", user]);
    expect(eqCalls("profiles")).toContainEqual(["id", user]);
  });

  it("reads the library in a fixed order, so a limit cuts the same end every time", async () => {
    await open();
    const calls = mocks.recorded.filter((entry) => entry.table === "exercises").flatMap((entry) => entry.calls);
    expect(calls).toContainEqual({ method: "order", args: ["slug"] });
  });

  it("fails closed when the profile cannot be read: no unit is assumed, so none is passed on and no load is shown", async () => {
    mocks.results.set("profiles", [{ data: null }]);
    expect(JSON.stringify(await open())).toContain('"unit":null');
    mocks.results.set("profiles", [{ data: { display_name: null, locale: "es", weight_unit: "lb", distance_unit: "km", timezone: "UTC" } }]);
    expect(JSON.stringify(await open())).toContain('"unit":"lb"');
  });

  it("uses the shared page frame", async () => {
    const page = JSON.stringify(await open());
    expect(page).not.toContain("max-w-3xl");
  });

  it("shows an error and not an empty library when a query fails", async () => {
    mocks.results.set("exercises", [{ error: { code: "57P01" } }]);
    await expect(open()).rejects.toThrow(/unavailable/);
  });
});
