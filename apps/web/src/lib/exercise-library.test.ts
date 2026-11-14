import { describe, expect, it } from "vitest";
import { buildMergeOptions, deleteFailure, mergeFailure } from "./exercise-library";

// The answers of public.delete_own_exercise and public.merge_own_exercise (migration 0033) are mapped by their fixed message prefix.

describe("deleteFailure", () => {
  it("says in use for the in use message and for a foreign key code", () => {
    expect(deleteFailure({ code: "23503", message: "exercise_in_use: routine lines, sets, maxes or workout prescriptions still use this exercise" })).toBe("in_use");
    expect(deleteFailure({ message: "exercise_in_use: anything" })).toBe("in_use");
    expect(deleteFailure({ code: "23503", message: 'update or delete on table "exercises" violates foreign key constraint' })).toBe("in_use");
  });

  it.each([
    ["a missing or foreign exercise", { code: "P0002", message: "exercise_not_found" }],
    ["a public exercise", { code: "42501", message: "exercise_public: a public exercise is not deleted here" }],
    ["no session", { code: "42501", message: "not signed in" }],
    ["an outage", { code: "57P01", message: "terminating connection" }],
    ["an empty error", {}],
  ])("is the same neutral failure for %s", (_label, error) => {
    expect(deleteFailure(error)).toBe("delete_failed");
  });
});

describe("mergeFailure", () => {
  it("maps each prefix of the function to its own code", () => {
    expect(mergeFailure({ code: "23505", message: "merge_conflict: a workout has sets of both exercises with the same number" })).toBe("merge_conflict");
    expect(mergeFailure({ code: "23503", message: "merge_blocked: something that is not yours still uses the exercise, nothing was merged" })).toBe("merge_blocked");
    expect(mergeFailure({ code: "23503", message: "exercise_in_use: x" })).toBe("merge_blocked");
    expect(mergeFailure({ code: "P0002", message: "target_not_found" })).toBe("target_invalid");
    expect(mergeFailure({ code: "22023", message: "target_not_public: the exercise to keep must be a public one" })).toBe("target_invalid");
  });

  it.each([
    ["a missing own exercise", { code: "P0002", message: "exercise_not_found" }],
    ["a public one as the own", { code: "42501", message: "exercise_public: a public exercise is not merged" }],
    ["the same id twice", { code: "22023", message: "invalid_exercise" }],
    ["an outage", { code: "57P01", message: "terminating connection" }],
    ["a bare 23505 that is not the merge conflict", { code: "23505", message: 'duplicate key value violates unique constraint "x"' }],
  ])("falls back to merge_failed for %s and never shows the raw error", (_label, error) => {
    expect(mergeFailure(error)).toBe("merge_failed");
  });
});

describe("buildMergeOptions", () => {
  const row = (id: string, slug: string, es: string, en: string) => ({ id, slug, exercise_translations: [{ locale: "es", name: es }, { locale: "en", name: en }] });
  const rows = [row("00000000-0000-4000-8000-000000000003", "c", "Sentadilla", "Squat"), row("00000000-0000-4000-8000-000000000001", "a", "Banca", "Bench"), row("00000000-0000-4000-8000-000000000002", "b", "Árbol", "Tree")];

  it("sorts by the name in the language of the person", () => {
    expect(buildMergeOptions(rows, "es", "x").map((option) => option.name)).toEqual(["Árbol", "Banca", "Sentadilla"]);
    expect(buildMergeOptions(rows, "en", "x").map((option) => option.name)).toEqual(["Bench", "Squat", "Tree"]);
  });

  it("never offers the own exercise itself", () => {
    expect(buildMergeOptions(rows, "es", "00000000-0000-4000-8000-000000000001").map((option) => option.id)).not.toContain("00000000-0000-4000-8000-000000000001");
  });
});
