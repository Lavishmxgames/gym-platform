import { beforeEach, describe, expect, it, vi } from "vitest";

// The check-in screen is private health data. Its queries name the own person, an outage stops the page
// instead of showing an empty list, and a row that does not fit the expected shape is an error.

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
      for (const method of ["select", "eq", "order", "limit", "maybeSingle"]) {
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
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => undefined,
  getTranslations: async () => (key: string, values?: Record<string, unknown>) => (values ? `${key}${JSON.stringify(values)}` : key),
}));
vi.mock("@/components/check-in-form", () => ({ CheckInForm: () => null }));
vi.mock("@/components/remove-check-in", () => ({ RemoveCheckIn: () => null }));

import CheckInPage from "./page";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const user = id(1);

const row = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: id(10 + n),
  checked_on: "2026-11-04",
  sleep_hours: "7.5",
  sleep_quality: 4,
  session_effort: 8,
  notes: "heavy legs",
  check_in_discomforts: [
    { zone: "knee", intensity: 3 },
    { zone: "neck", intensity: 8 },
  ],
  ...overrides,
});

const arrange = (checkIns: { data?: unknown; error?: unknown }, profile: { data?: unknown; error?: unknown } = { data: { display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: "UTC" } }) => {
  mocks.results.set("daily_check_ins", [checkIns]);
  mocks.results.set("profiles", [profile]);
};
const render = async (search: { error?: string } = {}) => JSON.stringify(await CheckInPage({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve(search) }));
const callsOf = (table: string, method: string) =>
  mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls.filter((call) => call.method === method).map((call) => call.args));

beforeEach(() => {
  mocks.recorded.length = 0;
  mocks.results.clear();
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } } });
  mocks.redirect.mockReset();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-04T12:00:00Z"));
});

describe("check-in page", () => {
  it("asks only for the rows of the own person, newest first, and for the own profile", async () => {
    arrange({ data: [row(1)] });
    await render();
    expect(callsOf("daily_check_ins", "eq")).toContainEqual(["user_id", user]);
    expect(callsOf("daily_check_ins", "order")).toContainEqual(["checked_on", { ascending: false }]);
    expect(callsOf("daily_check_ins", "limit")).toContainEqual([14]);
    expect(callsOf("profiles", "eq")).toContainEqual(["id", user]);
  });

  it("shows the notice about when to stop and a summary of each day", async () => {
    arrange({ data: [row(1)] });
    const html = await render();
    expect(html).toContain("noticeTitle");
    expect(html).toContain('summary.sleepHours{\\"hours\\":7.5}');
    expect(html).toContain('summary.sessionEffort{\\"effort\\":8}');
    expect(html).toContain("heavy legs");
    // Zones come out in the order of the list, neck before knee
    expect(html.indexOf("zones.neck")).toBeLessThan(html.indexOf("zones.knee"));
  });

  it("marks the entry of today in the time zone of the person", async () => {
    arrange({ data: [row(1, { checked_on: "2026-11-05" })] }, { data: { display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: "Pacific/Auckland" } });
    expect(await render()).toContain('" · today"');
    arrange({ data: [row(1, { checked_on: "2026-11-05" })] });
    expect(await render()).not.toContain('" · today"');
  });

  it("tells the form which day and time zone it is for, and when the time zone is a fallback", async () => {
    arrange({ data: [] });
    let html = await render();
    expect(html).toContain('"shownDay":"2026-11-04"');
    expect(html).toContain('"timeZone":"UTC"');
    expect(html).toContain('"timeZoneFallback":false');

    arrange({ data: [] }, { data: { display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: "Pacific/Auckland" } });
    html = await render();
    expect(html).toContain('"shownDay":"2026-11-05"');
    expect(html).toContain('"timeZone":"Pacific/Auckland"');
    expect(html).toContain('"timeZoneFallback":false');

    arrange({ data: [] }, { data: { display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: "Not/AZone" } });
    html = await render();
    expect(html).toContain('"timeZoneFallback":true');
    expect(html).toContain('"timeZone":"UTC"');

    arrange({ data: [] }, { data: null });
    expect(await render()).toContain('"timeZoneFallback":true');
  });

  it("offers a confirmed removal for each day, with the day in its label", async () => {
    arrange({ data: [row(1)] });
    const html = await render();
    expect(html).toContain('"checkInId":"' + id(11) + '"');
  });

  it("says there is nothing yet when the list is empty", async () => {
    arrange({ data: [] });
    expect(await render()).toContain('"empty"');
  });

  it("stops with an error on an outage instead of showing an empty list", async () => {
    arrange({ data: null, error: { message: "fetch failed" } });
    await expect(render()).rejects.toThrow("check-in unavailable");
    arrange({ data: [] }, { data: null, error: { message: "fetch failed" } });
    await expect(render()).rejects.toThrow("check-in unavailable");
  });

  it("rejects a row that does not fit the expected shape", async () => {
    arrange({ data: [row(1, { check_in_discomforts: [{ zone: "heart", intensity: 3 }] })] });
    await expect(render()).rejects.toThrow();
  });

  it("shows the failure of a removal", async () => {
    arrange({ data: [] });
    expect(await render({ error: "delete_failed" })).toContain("errors.delete_failed");
  });

  it("sends a signed out person to the login", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    await CheckInPage({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve({}) });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.recorded).toHaveLength(0);
  });
});
