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
      for (const method of ["select", "eq", "not", "order", "limit", "maybeSingle"]) {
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
  getTranslations: async () => (key: string, values?: Record<string, unknown>) => (values ? `${key}${JSON.stringify(values)}` : key),
}));
vi.mock("@/components/check-in-form", () => ({ CheckInForm: () => null }));
vi.mock("@/components/remove-check-in", () => ({ RemoveCheckIn: () => null }));
vi.mock("@/components/weekly-weight-form", () => ({ WeeklyWeightForm: () => null }));

import CheckInPage from "./page";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const user = id(1);

const row = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: id(10 + n),
  checked_on: "2026-11-04",
  sleep_hours: "7.5",
  sleep_quality: 4,
  session_effort: 8,
  digestive_tolerance: 2,
  notes: "heavy legs",
  check_in_discomforts: [
    { zone: "knee", intensity: 3 },
    { zone: "neck", intensity: 8 },
  ],
  ...overrides,
});

const arrange = (
  checkIns: { data?: unknown; error?: unknown },
  profile: { data?: unknown; error?: unknown } = { data: { display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: "UTC" } },
  weights: { data?: unknown; error?: unknown } = { data: [] },
) => {
  mocks.results.set("daily_check_ins", [checkIns]);
  mocks.results.set("profiles", [profile]);
  mocks.results.set("body_metrics", [weights]);
};
const weightRow = (measuredOn: string, kg: string) => ({ id: id(99), measured_on: measuredOn, weight_kg: kg });
const render = async (search: { error?: string; day?: string } = {}) => JSON.stringify(await CheckInPage({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve(search) }));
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
    // The whole window of the day picker: today and the 14 days before it
    expect(callsOf("daily_check_ins", "limit")).toContainEqual([15]);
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
    expect(html).toContain('"checkedOn":"2026-11-04"');
    expect(html).toContain('"timeZone":"UTC"');
    expect(html).toContain('"timeZoneFallback":false');

    arrange({ data: [] }, { data: { display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: "Pacific/Auckland" } });
    html = await render();
    expect(html).toContain('"checkedOn":"2026-11-05"');
    expect(html).toContain('"timeZone":"Pacific/Auckland"');
    expect(html).toContain('"timeZoneFallback":false');

    arrange({ data: [] }, { data: { display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: "Not/AZone" } });
    html = await render();
    expect(html).toContain('"timeZoneFallback":true');
    expect(html).toContain('"timeZone":"UTC"');

    arrange({ data: [] }, { data: null });
    expect(await render()).toContain('"timeZoneFallback":true');
  });

  it("shows the digestive tolerance of each day as the words the person chose, not as a score (issue 82)", async () => {
    arrange({ data: [row(1)] });
    const html = await render();
    expect(html).toContain('summary.digestive{\\"feeling\\":\\"digestive.2\\"}');
  });

  describe("the day to fill in", () => {
    it("is today by default, in the time zone of the person", async () => {
      arrange({ data: [] });
      const html = await render();
      expect(html).toContain('"checkedOn":"2026-11-04"');
      expect(html).toContain('"isToday":true');
    });

    it("offers a date input from 14 days back to today, in a form that posts nothing but the day (a GET)", async () => {
      arrange({ data: [] });
      const html = await render();
      expect(html).toContain('"method":"get"');
      expect(html).toContain('"type":"date"');
      expect(html).toContain('"min":"2026-10-21"');
      expect(html).toContain('"max":"2026-11-04"');
      expect(html).toContain('"name":"day"');
      expect(html).toContain('"htmlFor":"day"');
    });

    it("limits the window with the time zone: it is already the 5th in Auckland", async () => {
      arrange({ data: [] }, { data: { display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: "Pacific/Auckland" } });
      const html = await render();
      expect(html).toContain('"max":"2026-11-05"');
      expect(html).toContain('"min":"2026-10-22"');
    });

    it("shows a missed day and loads the check-in that day already has, to edit it", async () => {
      arrange({ data: [row(1, { checked_on: "2026-11-04" }), row(2, { checked_on: "2026-10-30", sleep_hours: "6", digestive_tolerance: 5 })] });
      const html = await render({ day: "2026-10-30" });
      expect(html).toContain('"checkedOn":"2026-10-30"');
      expect(html).toContain('"isToday":false');
      expect(html).toContain('"sleepHours":6');
      expect(html).toContain('"digestiveTolerance":5');
      expect(html).not.toContain("dayOutOfWindow");
    });

    it("shows an empty form for a missed day without a check-in", async () => {
      arrange({ data: [row(1, { checked_on: "2026-11-04" })] });
      const html = await render({ day: "2026-11-01" });
      expect(html).toContain('"checkedOn":"2026-11-01"');
      expect(html).toContain('"defaults":null');
    });

    it("accepts the edges, today and 14 days back", async () => {
      for (const day of ["2026-11-04", "2026-10-21"]) {
        arrange({ data: [] });
        const html = await render({ day });
        expect(html, day).toContain('"checkedOn":"' + day + '"');
        expect(html, day).not.toContain("dayOutOfWindow");
      }
    });

    it("falls back to today and says so for a future day, 15 days back or a value that is not a date", async () => {
      for (const day of ["2026-11-05", "2026-10-20", "2026-02-31", "abc", ""]) {
        arrange({ data: [] });
        const html = await render({ day });
        expect(html, day).toContain('"checkedOn":"2026-11-04"');
        expect(html, day).toContain("dayOutOfWindow");
      }
    });
  });

  describe("the weekly weight", () => {
    it("asks for the latest weight of the own person, newest first", async () => {
      arrange({ data: [] });
      await render();
      expect(callsOf("body_metrics", "eq")).toContainEqual(["user_id", user]);
      expect(callsOf("body_metrics", "order")).toContainEqual(["measured_on", { ascending: false }]);
      expect(callsOf("body_metrics", "limit")).toContainEqual([1]);
    });

    it("shows the reminder when there is no weight at all", async () => {
      arrange({ data: [] });
      expect(await render()).toContain('"reminderDue":true');
    });

    it("shows the reminder when the last weight is 7 days old or older", async () => {
      arrange({ data: [] }, undefined, { data: [weightRow("2026-10-28", "80.000")] });
      expect(await render()).toContain('"reminderDue":true');
    });

    it("does not show the reminder when there is a weight from the last 6 days", async () => {
      arrange({ data: [] }, undefined, { data: [weightRow("2026-10-29", "80.000")] });
      expect(await render()).toContain('"reminderDue":false');
      arrange({ data: [] }, undefined, { data: [weightRow("2026-11-04", "80.000")] });
      expect(await render()).toContain('"reminderDue":false');
    });

    it("counts the days in the time zone of the person", async () => {
      // It is the 5th in Auckland, so a weight of the 29th is 7 days old there and 6 days old in UTC
      arrange({ data: [] }, { data: { display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: "Pacific/Auckland" } }, { data: [weightRow("2026-10-29", "80.000")] });
      expect(await render()).toContain('"reminderDue":true');
    });

    it("writes the last weight in the unit of the profile", async () => {
      arrange({ data: [] }, { data: { display_name: null, locale: "es", weight_unit: "lb", distance_unit: "km", timezone: "UTC" } }, { data: [weightRow("2026-11-02", "72.575")] });
      const html = await render();
      expect(html).toContain('"unit":"lb"');
      expect(html).toContain("160 lb");
    });

    it("uses kg when the profile cannot be read as a profile", async () => {
      arrange({ data: [] }, { data: null });
      expect(await render()).toContain('"unit":"kg"');
    });

    it("stops with an error on an outage instead of showing the reminder", async () => {
      arrange({ data: [] }, undefined, { data: null, error: { message: "fetch failed" } });
      await expect(render()).rejects.toThrow("check-in unavailable");
    });

    describe("for a person who hides their weight (ADR 0017)", () => {
      const hiddenProfile = { data: { display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: "UTC", hide_weight: true } };

      it("collapses the form as optional, with no reminder and no last weight", async () => {
        arrange({ data: [] }, hiddenProfile, { data: [weightRow("2026-10-01", "80.000")] });
        const html = await render();
        expect(html).toContain('"optional":true');
        expect(html).toContain('"reminderDue":false');
        expect(html).toContain('"lastWeight":null');
        expect(html).not.toMatch(/80[.,]?0? ?kg/);
        expect(html).not.toContain("80.000");
      });

      it("does not nag even when there is no weight at all, and does not read the weights", async () => {
        arrange({ data: [] }, hiddenProfile);
        const html = await render();
        expect(html).toContain('"reminderDue":false');
        expect(callsOf("body_metrics", "select")).toEqual([]);
      });

      it("shows no weight in pounds either", async () => {
        arrange({ data: [] }, { data: { ...hiddenProfile.data, weight_unit: "lb" } }, { data: [weightRow("2026-10-01", "72.575")] });
        const html = await render();
        expect(html).not.toMatch(/160[.,]?0? ?lb/);
        expect(html).toContain('"lastWeight":null');
      });

      it("fails closed when the profile row cannot be parsed, even if it says hide_weight true", async () => {
        arrange({ data: [] }, { data: { ...hiddenProfile.data, locale: "xx" } }, { data: [weightRow("2026-10-01", "80.000")] });
        const html = await render();
        expect(html).toContain('"optional":true');
        expect(html).toContain('"reminderDue":false');
        expect(html).toContain('"lastWeight":null');
        expect(html).not.toMatch(/80[.,]?0? ?kg/);
        expect(callsOf("body_metrics", "select")).toEqual([]);
        arrange({ data: [] }, { data: null });
        expect(await render()).toContain('"optional":true');
      });

      it("throws the outage right after the profile and reads nothing else when the profile query fails", async () => {
        arrange({ data: [] }, { data: null, error: { message: "fetch failed" } }, { data: [weightRow("2026-10-01", "80.000")] });
        await expect(render()).rejects.toThrow("check-in unavailable");
        expect(mocks.recorded.map((entry) => entry.table)).toEqual(["profiles"]);
      });

      it("asks for the setting with the profile", async () => {
        arrange({ data: [] }, hiddenProfile);
        await render();
        expect(callsOf("profiles", "select").some((args) => String(args[0]).includes("hide_weight"))).toBe(true);
      });

      it("keeps the weight form as it was for a person who does not hide it", async () => {
        arrange({ data: [] }, { data: { ...hiddenProfile.data, hide_weight: false } });
        const html = await render();
        expect(html).toContain('"optional":false');
        expect(html).toContain('"reminderDue":true');
        arrange({ data: [] });
        expect(await render()).toContain('"optional":false');
      });
    });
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
