import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabase, type Result } from "@/test-supabase";

// Data leak review (issue 41). When the database fails, an action answers with a fixed code. It never hands back the text of the database
// error (it can carry a value, a column or a constraint name) and never echoes the text the person typed. It also logs neither. Fictitious data only.

const mocks = vi.hoisted(() => ({ client: null as unknown, redirect: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => mocks.client }));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/nutrition-preferences", () => ({ loadNutritionPreferences: async () => ({ status: "on", hideCalories: false, hideMacros: false }) }));

import { saveCheckInAction } from "./check-in";
import { createExerciseAction } from "./exercises";
import { createFoodAction } from "./nutrition-foods";
import { saveLogEntryAction } from "./nutrition-log";
import { createProgramAction } from "./programs";
import { saveProfileAction } from "./profile";

const ME = "11111111-1111-4111-8111-111111111111";
const TYPED = "TYPED_PAIN_NOTE_left_knee";
const DB_TEXT = "DBTEXT_row_weight_81.5_injury_key_users_email_key";
const FAILURE = { code: "XX000", message: DB_TEXT, details: DB_TEXT, hint: DB_TEXT };
const today = () => new Date().toISOString().slice(0, 10);

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};

const cases: { name: string; results: Record<string, Result | Result[]>; run: () => Promise<unknown> }[] = [
  {
    name: "saveProfileAction",
    results: { "profiles.update": { error: FAILURE } },
    run: () => saveProfileAction({}, form({ displayName: TYPED, locale: "es", weightUnit: "kg", distanceUnit: "km", timeZone: "Europe/Madrid" })),
  },
  {
    name: "saveCheckInAction",
    results: { "profiles.select": { data: { timezone: "UTC" } }, "rpc.save_check_in": { error: FAILURE } },
    run: () => saveCheckInAction({}, form({ checkedOn: today(), sleepHours: "7", sleepQuality: "3", sessionEffort: "6", digestiveTolerance: "3", notes: TYPED })),
  },
  {
    name: "createFoodAction",
    results: { "foods.insert": { error: FAILURE } },
    run: () => createFoodAction({}, form({ name: TYPED, kcal: "100", proteinG: "5", carbsG: "10", fatG: "1", portion_0_label: "cup", portion_0_grams: "30" })),
  },
  {
    name: "saveLogEntryAction",
    results: { "profiles.select": { data: { timezone: "UTC" } }, "food_logs.insert": { error: FAILURE } },
    run: () => saveLogEntryAction({}, form({ day: today(), meal: "breakfast", name: TYPED, amount: "100", unit: "g" })),
  },
  {
    name: "createProgramAction",
    results: { "rpc.create_program": { error: FAILURE } },
    run: () => createProgramAction({}, form({ name: TYPED, goal: TYPED, template: "blank" })),
  },
  {
    name: "createExerciseAction",
    results: { "exercises.select": { data: [] }, "exercises.insert": { error: FAILURE } },
    run: () => createExerciseAction({}, form({ nameEs: TYPED, nameEn: TYPED, descriptionEs: TYPED, descriptionEn: TYPED, category: "strength", equipment: "", defaultMeasure: "", defaultLoadRule: "" })),
  },
];

const spies: ReturnType<typeof vi.spyOn>[] = [];
beforeEach(() => {
  vi.stubEnv("NUTRITION_ENABLED", "true");
  mocks.redirect.mockReset();
  for (const method of ["log", "info", "warn", "error", "debug"] as const) spies.push(vi.spyOn(console, method).mockImplementation(() => undefined));
});
afterEach(() => {
  vi.unstubAllEnvs();
  for (const spy of spies.splice(0)) spy.mockRestore();
});

describe.each(cases)("$name when the database fails", (entry) => {
  it("answers with a fixed code and does not echo the typed text or the database text", async () => {
    mocks.client = makeSupabase(entry.results, { id: ME }).client;
    // A redirect throws in a real request, here it only records where it goes
    const answer = await entry.run().catch((error: unknown) => ({ thrown: String(error) }));
    const seen = JSON.stringify({ answer, redirects: mocks.redirect.mock.calls });
    expect(seen).not.toContain(DB_TEXT);
    expect(seen).not.toContain(TYPED);
    expect(seen).not.toMatch(/XX000/);
    // It is a failure, not a success that hides it
    expect(answer).toMatchObject({ error: expect.stringMatching(/^[a-z_]{3,40}$/) });
  });

  it("logs nothing from the failure", async () => {
    mocks.client = makeSupabase(entry.results, { id: ME }).client;
    await entry.run().catch(() => undefined);
    const printed = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    expect(printed).not.toContain(DB_TEXT);
    expect(printed).not.toContain(TYPED);
  });
});

describe("a request that never gets an answer", () => {
  it("does not echo anything either", async () => {
    mocks.client = makeSupabase({ "profiles.update": { throws: true } }, { id: ME }).client;
    const answer = await saveProfileAction({}, form({ displayName: TYPED, locale: "es", weightUnit: "kg", distanceUnit: "km", timeZone: "Europe/Madrid" })).catch((error: unknown) => ({ thrown: String(error) }));
    expect(JSON.stringify(answer)).not.toContain(TYPED);
  });
});
