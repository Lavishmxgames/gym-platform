import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabase, type Result } from "@/test-supabase";

const mocks = vi.hoisted(() => ({
  client: null as unknown,
  redirect: vi.fn(),
  assertConsent: vi.fn(),
  requireConsentForAction: vi.fn(),
  prefs: { status: "on", hideCalories: false, hideMacros: false } as { status: string; hideCalories: boolean; hideMacros: boolean; hideWater?: boolean },
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => mocks.client }));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/lib/consent-gate", () => ({ assertConsent: () => mocks.assertConsent(), requireConsentForAction: () => mocks.requireConsentForAction() }));
vi.mock("@/lib/nutrition-preferences", () => ({ loadNutritionPreferences: async () => mocks.prefs }));

import { deleteTargetAction, saveTargetGroupAction, updateTargetAction } from "./nutrition-targets";

const ME = "11111111-1111-4111-8111-111111111111";
const ROW = "22222222-2222-4222-8222-222222222222";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const setup = (results: Record<string, Result | Result[]> = {}, user: { id: string } | null = { id: ME }) => {
  const supabase = makeSupabase({ "profiles.select": { data: { timezone: "UTC" } }, ...results }, user);
  mocks.client = supabase.client;
  return supabase;
};
const insertedRows = (supabase: ReturnType<typeof makeSupabase>) => supabase.on("nutrition_targets", "insert")[0]?.args[0] as Record<string, unknown>[];

const valid = { validFrom: "2026-11-15", all_kcal: "2200", all_proteinG: "110", all_carbsG: "260", all_fatG: "70", all_waterMl: "2000" };

beforeEach(() => {
  // The release switch of the feature is on for these tests, the off case has its own tests
  vi.stubEnv("NUTRITION_ENABLED", "true");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
  mocks.redirect.mockReset();
  mocks.assertConsent.mockReset().mockResolvedValue(null);
  mocks.requireConsentForAction.mockReset().mockResolvedValue(undefined);
  mocks.prefs = { status: "on", hideCalories: false, hideMacros: false };
  setup();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("saveTargetGroupAction", () => {
  it("starts with the consent check and touches nothing when it refuses", async () => {
    const supabase = setup();
    mocks.assertConsent.mockResolvedValue("consent_required");
    expect(await saveTargetGroupAction({}, form(valid))).toEqual({ error: "consent_required" });
    expect(supabase.calls).toEqual([]);
  });

  it("writes nothing when nutrition is off or the preferences cannot be read", async () => {
    for (const status of ["off", "error"]) {
      const supabase = setup();
      mocks.prefs = { status, hideCalories: true, hideMacros: true };
      expect(await saveTargetGroupAction({}, form(valid))).toEqual({ error: status === "off" ? "nutrition_off" : "unavailable" });
      expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
      // Nothing is read either: not even the ids of an existing group
      expect(supabase.on("nutrition_targets", "select")).toEqual([]);
    }
  });

  it("refuses everything when the release switch is off, before touching the database, whatever the preferences say", async () => {
    for (const value of [undefined, "", "false", "TRUE", "1"]) {
      vi.stubEnv("NUTRITION_ENABLED", value as string);
      const supabase = setup();
      expect(await saveTargetGroupAction({}, form(valid))).toEqual({ error: "feature_off" });
      expect(await updateTargetAction({}, form({ targetId: ROW, kcal: "2000" }))).toEqual({ error: "feature_off" });
      await deleteTargetAction(form({ targetId: ROW }));
      expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app", locale: "en" });
      expect(supabase.calls).toEqual([]);
    }
  });

  it("inserts the whole group in ONE call, as manual, for the owner of the session, never an upsert", async () => {
    const supabase = setup();
    const result = await saveTargetGroupAction({}, form({ ...valid, user_id: "99999999-9999-4999-8999-999999999999", source: "coach", day_0_weekday: "6", day_0_kcal: "2500", day_0_carbsG: "320" }));
    expect(result).toEqual({ saved: true });
    expect(supabase.on("nutrition_targets", "insert")).toHaveLength(1);
    expect(insertedRows(supabase)).toEqual([
      { user_id: ME, valid_from: "2026-11-15", weekday: null, source: "manual", kcal: 2200, protein_g: 110, carbs_g: 260, fat_g: 70, water_ml: 2000 },
      { user_id: ME, valid_from: "2026-11-15", weekday: 6, source: "manual", kcal: 2500, protein_g: null, carbs_g: 320, fat_g: null, water_ml: null },
    ]);
    expect(supabase.calls.some((call) => ["upsert", "update", "delete"].includes(call.method))).toBe(false);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition/targets?saved=1", locale: "en" });
  });

  it("accepts any subset, as little as one value, and a group with only a weekday row", async () => {
    let supabase = setup();
    expect(await saveTargetGroupAction({}, form({ validFrom: "2026-11-15", all_waterMl: "1800" }))).toEqual({ saved: true });
    expect(insertedRows(supabase)).toHaveLength(1);
    supabase = setup();
    expect(await saveTargetGroupAction({}, form({ validFrom: "2026-11-20", day_2_weekday: "7", day_2_proteinG: "90" }))).toEqual({ saved: true });
    expect(insertedRows(supabase)).toEqual([{ user_id: ME, valid_from: "2026-11-20", weekday: 7, source: "manual", kcal: null, protein_g: 90, carbs_g: null, fat_g: null, water_ml: null }]);
  });

  it("reads a decimal comma and up to two decimals", async () => {
    const supabase = setup();
    await saveTargetGroupAction({}, form({ validFrom: "2026-11-15", all_waterMl: "1500,5", all_proteinG: "95.25" }));
    expect(insertedRows(supabase)[0]).toMatchObject({ water_ml: 1500.5, protein_g: 95.25 });
  });

  describe("hidden values are never written (ADR 0029)", () => {
    it("ignores kcal that arrives while calories are hidden", async () => {
      mocks.prefs = { status: "on", hideCalories: true, hideMacros: false };
      const supabase = setup();
      await saveTargetGroupAction({}, form(valid));
      expect(insertedRows(supabase)[0]).toMatchObject({ kcal: null, protein_g: 110, carbs_g: 260, fat_g: 70, water_ml: 2000 });
    });

    it("ignores the macros that arrive while macros are hidden", async () => {
      mocks.prefs = { status: "on", hideCalories: false, hideMacros: true };
      const supabase = setup();
      await saveTargetGroupAction({}, form(valid));
      expect(insertedRows(supabase)[0]).toMatchObject({ kcal: 2200, protein_g: null, carbs_g: null, fat_g: null, water_ml: 2000 });
    });

    it("keeps only water when both are hidden, and does not complain about a hidden field that is nonsense", async () => {
      mocks.prefs = { status: "on", hideCalories: true, hideMacros: true };
      const supabase = setup();
      expect(await saveTargetGroupAction({}, form({ ...valid, all_kcal: "abc", all_proteinG: "-4" }))).toEqual({ saved: true });
      expect(insertedRows(supabase)[0]).toMatchObject({ kcal: null, protein_g: null, carbs_g: null, fat_g: null, water_ml: 2000 });
    });

    it("ignores the water that arrives while water is hidden, and does not complain when it is nonsense", async () => {
      mocks.prefs = { status: "on", hideCalories: false, hideMacros: false, hideWater: true };
      const supabase = setup();
      expect(await saveTargetGroupAction({}, form({ ...valid, all_waterMl: "abc" }))).toEqual({ saved: true });
      expect(insertedRows(supabase)[0]).toMatchObject({ kcal: 2200, protein_g: 110, carbs_g: 260, fat_g: 70, water_ml: null });
    });

    it("needs a visible value when everything is hidden, water included", async () => {
      mocks.prefs = { status: "on", hideCalories: true, hideMacros: true, hideWater: true };
      const supabase = setup();
      expect(await saveTargetGroupAction({}, form(valid))).toEqual({ error: "invalid_input", fieldErrors: { form: "empty" } });
      expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
    });

    it("needs a visible value: a hidden one does not count as the one that is required", async () => {
      mocks.prefs = { status: "on", hideCalories: true, hideMacros: true };
      const supabase = setup();
      const result = await saveTargetGroupAction({}, form({ validFrom: "2026-11-15", all_kcal: "2000", all_proteinG: "100" }));
      expect(result).toEqual({ error: "invalid_input", fieldErrors: { form: "empty" } });
      expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
    });
  });

  describe("the ranges of the CHECK constraints of migration 0038", () => {
    const limits = { kcal: 10000, proteinG: 500, carbsG: 1500, fatG: 500, waterMl: 10000 } as const;
    for (const [key, max] of Object.entries(limits)) {
      it(`accepts ${key} at ${max}, refuses above it, zero and a negative`, async () => {
        const field = `all_${key}`;
        let supabase = setup();
        expect(await saveTargetGroupAction({}, form({ validFrom: "2026-11-15", [field]: String(max) }))).toEqual({ saved: true });
        expect(insertedRows(supabase)).toHaveLength(1);
        for (const bad of [String(max + 1), "10001", "0", "0,00"]) {
          supabase = setup();
          const result = await saveTargetGroupAction({}, form({ validFrom: "2026-11-15", [field]: bad }));
          if (bad === "10001" && max === 10000) expect(result.fieldErrors?.[field]).toBe("range");
          else expect(result.fieldErrors?.[field], bad).toBe("range");
          expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
        }
        const text = await saveTargetGroupAction({}, form({ validFrom: "2026-11-15", [field]: "-5" }));
        expect(text.fieldErrors?.[field]).toBe("number");
      });
    }

    it("refuses text, an exponent and a thousands separator, naming the field", async () => {
      for (const bad of ["abc", "1e3", "1.000,5", "2 000", "NaN"]) {
        const result = await saveTargetGroupAction({}, form({ validFrom: "2026-11-15", all_kcal: bad, all_waterMl: "1000" }));
        expect(result.error, bad).toBe("invalid_input");
        expect(result.fieldErrors, bad).toEqual({ all_kcal: "number" });
      }
    });
  });

  describe("the start day", () => {
    it("accepts today and up to today plus 366 days", async () => {
      for (const day of ["2026-11-15", "2027-11-16"]) {
        setup();
        expect(await saveTargetGroupAction({}, form({ ...valid, validFrom: day })), day).toEqual({ saved: true });
      }
    });

    it("refuses yesterday, a day beyond 366 days, and what is not a date", async () => {
      for (const [day, code] of [["2026-11-14", "date_past"], ["2027-11-17", "date_far"], ["2026-02-30", "date"], ["", "date"], ["soon", "date"]] as const) {
        const supabase = setup();
        expect(await saveTargetGroupAction({}, form({ ...valid, validFrom: day })), day).toEqual({ error: "invalid_input", fieldErrors: { validFrom: code } });
        expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
      }
      expect((await saveTargetGroupAction({}, form(Object.fromEntries(Object.entries(valid).filter(([key]) => key !== "validFrom"))))).fieldErrors).toEqual({ validFrom: "date" });
    });

    it("counts today in the time zone of the profile, as the database does", async () => {
      // 2026-11-15 12:00 UTC is already the 16th in Kiritimati (UTC+14) and still the 15th in Honolulu (UTC-10)
      setup({ "profiles.select": { data: { timezone: "Pacific/Kiritimati" } } });
      expect((await saveTargetGroupAction({}, form({ ...valid, validFrom: "2026-11-15" }))).fieldErrors?.validFrom).toBe("date_past");
      setup({ "profiles.select": { data: { timezone: "Pacific/Kiritimati" } } });
      expect(await saveTargetGroupAction({}, form({ ...valid, validFrom: "2026-11-16" }))).toEqual({ saved: true });
      setup({ "profiles.select": { data: { timezone: "Pacific/Honolulu" } } });
      expect(await saveTargetGroupAction({}, form({ ...valid, validFrom: "2026-11-15" }))).toEqual({ saved: true });
    });

    it("falls back to UTC for a time zone nobody knows, and fails when the profile cannot be read", async () => {
      setup({ "profiles.select": { data: { timezone: "Mars/Olympus" } } });
      expect(await saveTargetGroupAction({}, form(valid))).toEqual({ saved: true });
      setup({ "profiles.select": { data: null, error: { code: "57014" } } });
      expect(await saveTargetGroupAction({}, form(valid))).toEqual({ error: "unavailable" });
    });
  });

  describe("the weekday rows", () => {
    it("asks for a weekday when a row has numbers but no weekday", async () => {
      const result = await saveTargetGroupAction({}, form({ ...valid, day_0_kcal: "2500" }));
      expect(result).toEqual({ error: "invalid_input", fieldErrors: { day_0_weekday: "weekday_required" } });
    });

    it("refuses a weekday outside 1 to 7, a text weekday and a decimal one", async () => {
      for (const bad of ["0", "8", "x", "2.5", "-1"]) {
        const result = await saveTargetGroupAction({}, form({ ...valid, day_0_weekday: bad, day_0_kcal: "2500" }));
        expect(result.fieldErrors?.day_0_weekday, bad).toBe("weekday_required");
      }
    });

    it("refuses a repeated weekday and a weekday row with no numbers", async () => {
      const repeated = await saveTargetGroupAction({}, form({ ...valid, day_0_weekday: "6", day_0_kcal: "2500", day_1_weekday: "6", day_1_kcal: "2600" }));
      expect(repeated.fieldErrors).toEqual({ day_1_weekday: "duplicate_weekday" });
      const empty = await saveTargetGroupAction({}, form({ ...valid, day_0_weekday: "6" }));
      expect(empty.fieldErrors).toEqual({ day_0_form: "empty" });
    });

    it("skips an unused extra row, and keeps seven rows at most", async () => {
      const supabase = setup();
      const days = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].flatMap((day, index) => [[`day_${index}_weekday`, String(day)], [`day_${index}_waterMl`, "1500"]]));
      expect(await saveTargetGroupAction({}, form({ ...valid, ...days }))).toEqual({ saved: true });
      expect(insertedRows(supabase)).toHaveLength(8);
      const extra = setup();
      expect(await saveTargetGroupAction({}, form({ ...valid, day_0_weekday: "", day_0_kcal: "", day_9_weekday: "3", day_9_kcal: "1000" }))).toEqual({ saved: true });
      expect(insertedRows(extra)).toHaveLength(1);
    });

    it("refuses a form with nothing in it", async () => {
      expect(await saveTargetGroupAction({}, form({ validFrom: "2026-11-15" }))).toEqual({ error: "invalid_input", fieldErrors: { form: "empty" } });
    });
  });

  describe("a group never joins an existing group of the same start day (B1)", () => {
    it("refuses a start day that already has a row, reading only ids, and inserts nothing", async () => {
      const supabase = setup({ "nutrition_targets.select": { data: [{ id: ROW }] } });
      // A Saturday only group, then an every-day row plus a Monday row for the same day: the unique indexes would let it through
      const result = await saveTargetGroupAction({}, form({ validFrom: "2026-11-15", all_kcal: "2000", day_0_weekday: "1", day_0_kcal: "1800" }));
      expect(result).toEqual({ error: "invalid_input", fieldErrors: { validFrom: "duplicate_group" } });
      expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
      expect(supabase.on("nutrition_targets", "select")[0]?.args).toEqual(["id"]);
      expect(supabase.on("nutrition_targets", "eq").map((call) => call.args)).toEqual([["user_id", ME], ["valid_from", "2026-11-15"]]);
    });

    it("refuses it for a Saturday only group already saved, and for the same weekday too", async () => {
      for (const body of [{ all_kcal: "2000", day_0_weekday: "1", day_0_kcal: "1800" }, { day_0_weekday: "6", day_0_kcal: "2500" }, { all_kcal: "2100" }]) {
        const supabase = setup({ "nutrition_targets.select": { data: [{ id: ROW }] } });
        expect((await saveTargetGroupAction({}, form({ validFrom: "2026-11-15", ...body }))).fieldErrors).toEqual({ validFrom: "duplicate_group" });
        expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
      }
    });

    it("saves when no row starts that day, and checks a different day on its own", async () => {
      const supabase = setup({ "nutrition_targets.select": { data: [] } });
      expect(await saveTargetGroupAction({}, form({ validFrom: "2026-11-20", all_kcal: "2000" }))).toEqual({ saved: true });
      expect(supabase.on("nutrition_targets", "eq").map((call) => call.args)).toContainEqual(["valid_from", "2026-11-20"]);
      expect(supabase.on("nutrition_targets", "insert")).toHaveLength(1);
    });

    it("fails closed when the check cannot be read, and keeps the 23505 answer for a race", async () => {
      const supabase = setup({ "nutrition_targets.select": { data: null, error: { code: "57014" } } });
      expect(await saveTargetGroupAction({}, form(valid))).toEqual({ error: "unavailable" });
      expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
      setup({ "nutrition_targets.select": { data: [] }, "nutrition_targets.insert": { error: { code: "23505" } } });
      expect((await saveTargetGroupAction({}, form(valid))).fieldErrors).toEqual({ validFrom: "duplicate_group" });
    });
  });

  describe("what the database answers", () => {
    it("explains a group that already starts that day (23505)", async () => {
      setup({ "nutrition_targets.insert": { error: { code: "23505" } } });
      expect(await saveTargetGroupAction({}, form(valid))).toEqual({ error: "invalid_input", fieldErrors: { validFrom: "duplicate_group" } });
    });

    it("explains a day the policy refused (42501) as a past day", async () => {
      setup({ "nutrition_targets.insert": { error: { code: "42501" } } });
      expect(await saveTargetGroupAction({}, form(valid))).toEqual({ error: "invalid_input", fieldErrors: { validFrom: "date_past" } });
    });

    it("explains a reached cap (23514 limit_reached)", async () => {
      setup({ "nutrition_targets.insert": { error: { code: "23514", message: "limit_reached: nutrition_targets" } } });
      expect(await saveTargetGroupAction({}, form(valid))).toEqual({ error: "limit_reached" });
    });

    it("does not call another check violation a cap, and keeps an outage apart from a refusal", async () => {
      setup({ "nutrition_targets.insert": { error: { code: "23514", message: "new row violates check constraint" } } });
      expect(await saveTargetGroupAction({}, form(valid))).toEqual({ error: "save_failed" });
      setup({ "nutrition_targets.insert": { error: { code: "57014" } } });
      expect(await saveTargetGroupAction({}, form(valid))).toEqual({ error: "unavailable" });
      setup({ "nutrition_targets.insert": { error: { message: "network" } } });
      expect(await saveTargetGroupAction({}, form(valid))).toEqual({ error: "unavailable" });
      expect(mocks.redirect).not.toHaveBeenCalled();
    });

    it("sends a person without a session to log in", async () => {
      const supabase = setup({}, null);
      await saveTargetGroupAction({}, form(valid));
      expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
      expect(supabase.on("nutrition_targets", "insert")).toEqual([]);
    });
  });
});

describe("updateTargetAction", () => {
  const updated = { "nutrition_targets.update": { data: [{ id: ROW }] } };

  it("starts with the consent check", async () => {
    const supabase = setup(updated);
    mocks.assertConsent.mockResolvedValue("unavailable");
    expect(await updateTargetAction({}, form({ targetId: ROW, kcal: "2000" }))).toEqual({ error: "unavailable" });
    expect(supabase.calls).toEqual([]);
  });

  it("updates by id and by owner with an UPDATE, never an upsert, and writes only the value columns", async () => {
    const supabase = setup(updated);
    const result = await updateTargetAction({}, form({ targetId: ROW, kcal: "2100", waterMl: "2200", valid_from: "2020-01-01", weekday: "3", source: "coach", user_id: "x" }));
    expect(result).toEqual({ saved: true });
    expect(supabase.on("nutrition_targets", "update")[0]?.args[0]).toEqual({ kcal: 2100, protein_g: null, carbs_g: null, fat_g: null, water_ml: 2200 });
    expect(supabase.on("nutrition_targets", "eq").map((call) => call.args)).toEqual([["id", ROW], ["user_id", ME]]);
    expect(supabase.calls.some((call) => ["upsert", "insert"].includes(call.method))).toBe(false);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition/targets?saved=1", locale: "en" });
  });

  it("does not write a hidden column, so a hidden value is neither read nor changed", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: false };
    const supabase = setup(updated);
    await updateTargetAction({}, form({ targetId: ROW, kcal: "9999", proteinG: "100" }));
    const written = supabase.on("nutrition_targets", "update")[0]?.args[0] as Record<string, unknown>;
    expect(written).not.toHaveProperty("kcal");
    expect(written).toEqual({ protein_g: 100, carbs_g: null, fat_g: null, water_ml: null });
  });

  it("writes only water when everything else is hidden", async () => {
    mocks.prefs = { status: "on", hideCalories: true, hideMacros: true };
    const supabase = setup(updated);
    await updateTargetAction({}, form({ targetId: ROW, waterMl: "1900", kcal: "1", proteinG: "1" }));
    expect(supabase.on("nutrition_targets", "update")[0]?.args[0]).toEqual({ water_ml: 1900 });
  });

  it("does not write the water of an update while water is hidden", async () => {
    mocks.prefs = { status: "on", hideCalories: false, hideMacros: true, hideWater: true };
    const supabase = setup(updated);
    await updateTargetAction({}, form({ targetId: ROW, kcal: "2100", waterMl: "1900", proteinG: "9" }));
    const written = supabase.on("nutrition_targets", "update")[0]?.args[0];
    expect(written).toEqual({ kcal: 2100 });
    expect(written).not.toHaveProperty("water_ml");
  });

  it("refuses an id that is not a uuid, before reading anything", async () => {
    const supabase = setup(updated);
    for (const id of ["", "1", "../x", "22222222-2222-4222-8222-22222222222"]) {
      expect(await updateTargetAction({}, form({ targetId: id, kcal: "2000" })), id).toEqual({ error: "invalid_input" });
    }
    expect(await updateTargetAction({}, new FormData())).toEqual({ error: "invalid_input" });
    expect(supabase.calls).toEqual([]);
  });

  it("refuses nutrition that is off, numbers out of range, and no value at all", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true };
    expect(await updateTargetAction({}, form({ targetId: ROW, kcal: "2000" }))).toEqual({ error: "nutrition_off" });
    mocks.prefs = { status: "error", hideCalories: true, hideMacros: true };
    expect(await updateTargetAction({}, form({ targetId: ROW, kcal: "2000" }))).toEqual({ error: "unavailable" });
    mocks.prefs = { status: "on", hideCalories: false, hideMacros: false };
    expect((await updateTargetAction({}, form({ targetId: ROW, kcal: "10001" }))).fieldErrors).toEqual({ kcal: "range" });
    expect((await updateTargetAction({}, form({ targetId: ROW, kcal: "x" }))).fieldErrors).toEqual({ kcal: "number" });
    expect((await updateTargetAction({}, form({ targetId: ROW }))).fieldErrors).toEqual({ form: "empty" });
  });

  it("says the row cannot be changed when no row came back (a past row, or one that is not yours)", async () => {
    setup({ "nutrition_targets.update": { data: [] } });
    expect(await updateTargetAction({}, form({ targetId: ROW, kcal: "2000" }))).toEqual({ error: "not_editable" });
    setup({ "nutrition_targets.update": { data: [{ id: ROW }, { id: ROW }] } });
    expect(await updateTargetAction({}, form({ targetId: ROW, kcal: "2000" }))).toEqual({ error: "not_editable" });
    setup({ "nutrition_targets.update": { data: null, error: { code: "57014" } } });
    expect(await updateTargetAction({}, form({ targetId: ROW, kcal: "2000" }))).toEqual({ error: "unavailable" });
  });
});

describe("deleteTargetAction", () => {
  const removed = { "nutrition_targets.delete": { data: [{ id: ROW }] } };

  it("starts with the consent check", async () => {
    setup(removed);
    mocks.requireConsentForAction.mockRejectedValue(new Error("redirected"));
    await expect(deleteTargetAction(form({ targetId: ROW }))).rejects.toThrow("redirected");
    expect(mocks.client && (mocks.client as { auth: unknown }).auth).toBeDefined();
  });

  it("removes by id and by owner, outside any window, and says so", async () => {
    const supabase = setup(removed);
    await deleteTargetAction(form({ targetId: ROW, user_id: "99999999-9999-4999-8999-999999999999" }));
    expect(supabase.on("nutrition_targets", "eq").map((call) => call.args)).toEqual([["id", ROW], ["user_id", ME]]);
    // No date is read or compared: removing is allowed for a past row too
    expect(supabase.on("profiles", "select")).toEqual([]);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition/targets?removed=1", locale: "en" });
  });

  it("still removes the row when nutrition is OFF (issue 226), and lands on the neutral page", async () => {
    mocks.prefs = { status: "off", hideCalories: true, hideMacros: true };
    const supabase = setup(removed);
    await deleteTargetAction(form({ targetId: ROW }));
    expect(supabase.on("nutrition_targets", "eq").map((call) => call.args)).toEqual([["id", ROW], ["user_id", ME]]);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition/saved-data?removed=1", locale: "en" });
    setup({ "nutrition_targets.delete": { data: [] } });
    await deleteTargetAction(form({ targetId: ROW }));
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition/saved-data?error=remove", locale: "en" });
  });

  it("does nothing and goes to the welcome screen when the preference cannot be read", async () => {
    mocks.prefs = { status: "error", hideCalories: true, hideMacros: true };
    const supabase = setup(removed);
    await deleteTargetAction(form({ targetId: ROW }));
    expect(supabase.on("nutrition_targets", "delete")).toEqual([]);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/nutrition", locale: "en" });
  });

  it("refuses a bad id without a query, and reports a row that did not go", async () => {
    const supabase = setup(removed);
    await deleteTargetAction(form({ targetId: "nope" }));
    expect(supabase.on("nutrition_targets", "delete")).toEqual([]);
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition/targets?error=delete", locale: "en" });
    setup({ "nutrition_targets.delete": { data: [] } });
    await deleteTargetAction(form({ targetId: ROW }));
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition/targets?error=delete", locale: "en" });
    setup({ "nutrition_targets.delete": { data: null, error: { code: "57014" } } });
    await deleteTargetAction(form({ targetId: ROW }));
    expect(mocks.redirect).toHaveBeenLastCalledWith({ href: "/app/nutrition/targets?error=delete", locale: "en" });
  });
});
