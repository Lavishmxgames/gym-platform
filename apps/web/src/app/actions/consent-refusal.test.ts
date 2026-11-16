import { beforeEach, describe, expect, it, vi } from "vitest";

// Issue 183: a write action that is refused by the consent check touches nothing. The client of the database is a trap that fails the
// test if anything asks for it, and the form is empty on purpose: the refusal does not depend on what was sent.

const mocks = vi.hoisted(() => ({ assertConsent: vi.fn(), requireConsentForAction: vi.fn(), createClient: vi.fn() }));

vi.mock("@/lib/consent-gate", () => ({ assertConsent: mocks.assertConsent, requireConsentForAction: mocks.requireConsentForAction }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn() }));

// Explicit paths, so the bundler can see every module (no dynamic import with a variable)
const modules = import.meta.glob<Record<string, unknown>>("./*.ts", { eager: false });
const load = (file: string) => modules[`./${file}.ts`]!();

const stateActions = [
  ["check-in", "saveCheckInAction"],
  ["check-in", "saveWeeklyWeightAction"],
  ["exercises", "createExerciseAction"],
  ["exercises", "updateExerciseAction"],
  ["nutrition", "activateNutritionAction"],
  ["nutrition", "saveNutritionPreferencesAction"],
  ["nutrition-targets", "saveTargetGroupAction"],
  ["nutrition-targets", "updateTargetAction"],
  ["nutrition-log", "saveLogEntryAction"],
  ["nutrition-log", "updateLogEntryAction"],
  ["nutrition-log", "addWaterAction"],
  ["nutrition-import", "previewNutritionImportAction"],
  ["nutrition-import", "saveImportedMenuAction"],
  ["nutrition-import", "saveImportedTargetsAction"],
  ["nutrition-menus", "activateMenuAction"],
  ["nutrition-menus", "finishMenuAction"],
  ["nutrition-menus", "removeMenuAction"],
  ["nutrition-menus", "copyMenuLineToLogAction"],
  ["nutrition-foods", "createFoodAction"],
  ["nutrition-foods", "updateFoodAction"],
  ["maxes", "addMaxAction"],
  ["maxes", "saveEstimateAction"],
  ["maxes", "correctMaxAction"],
  ["profile", "saveProfileAction"],
  ["program-import", "importProgramAction"],
  ["programs", "createProgramAction"],
  ["programs", "activateProgramAction"],
  ["programs", "finishProgramAction"],
  ["workouts", "addSetAction"],
  ["sign-out-everywhere", "signOutEverywhereAction"],
] as const;

const voidActions = [
  ["check-in", "deleteCheckInAction"],
  ["exercises", "deleteExerciseAction"],
  ["exercises", "mergeExerciseAction"],
  ["maxes", "deleteMaxAction"],
  ["nutrition-targets", "deleteTargetAction"],
  ["nutrition-log", "deleteLogEntryAction"],
  ["nutrition-log", "deleteWaterAction"],
  ["nutrition-foods", "deleteFoodAction"],
  ["programs", "deleteProgramAction"],
  ["workouts", "startWorkoutAction"],
  ["workouts", "startPlannedWorkoutAction"],
  ["workouts", "deleteSetAction"],
  ["workouts", "finishWorkoutAction"],
  ["workouts", "discardWorkoutAction"],
] as const;

beforeEach(() => {
  mocks.assertConsent.mockReset();
  mocks.requireConsentForAction.mockReset();
  mocks.createClient.mockReset().mockImplementation(() => {
    throw new Error("the database must not be touched");
  });
});

describe("a refused state action", () => {
  it.each(stateActions)("%s %s returns the fixed code and touches nothing", async (file, name) => {
    const actions = (await load(file)) as Record<string, (previous: unknown, form: FormData) => Promise<{ error?: string }>>;
    for (const refusal of ["consent_required", "unavailable"]) {
      mocks.assertConsent.mockResolvedValueOnce(refusal);
      expect(await actions[name]!({}, new FormData())).toEqual({ error: refusal });
    }
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
});

describe("a refused void action", () => {
  it.each(voidActions)("%s %s stops where the check stops it and touches nothing", async (file, name) => {
    const actions = (await load(file)) as Record<string, (form: FormData) => Promise<void>>;
    mocks.requireConsentForAction.mockRejectedValueOnce(new Error("refused"));
    await expect(actions[name]!(new FormData())).rejects.toThrow("refused");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
});
