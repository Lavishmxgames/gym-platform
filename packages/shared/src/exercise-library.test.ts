import { describe, expect, it } from "vitest";
import { exerciseCategories, EXERCISE_LIBRARY, exerciseMatches, mergeExerciseInputSchema, ownExerciseInputSchema, paginate, parseExerciseListQuery, uniqueExerciseSlug } from "./index";

describe("parseExerciseListQuery", () => {
  it("defaults to everything on the first page", () => {
    expect(parseExerciseListQuery({})).toEqual({ q: "", origin: "all", category: null, equipment: null, muscle: null, page: 1 });
  });

  it("accepts the whitelisted values", () => {
    expect(parseExerciseListQuery({ q: " press ", origin: "own", category: "core", equipment: "trap_bar", muscle: "glutes", page: "3" })).toEqual({ q: "press", origin: "own", category: "core", equipment: "trap_bar", muscle: "glutes", page: 3 });
  });

  it("drops what is not on a whitelist instead of failing", () => {
    const parsed = parseExerciseListQuery({ origin: "admin", category: "strength' OR 1=1", equipment: "%", muscle: "x' or 1=1", page: "-4" });
    expect(parsed).toEqual({ q: "", origin: "all", category: null, equipment: null, muscle: null, page: 1 });
    expect(parseExerciseListQuery({ page: "0" }).page).toBe(1);
    expect(parseExerciseListQuery({ page: "99999" }).page).toBe(1);
    expect(parseExerciseListQuery({ page: "1e3" }).page).toBe(1);
  });

  it("uses the first value when a parameter is repeated", () => {
    expect(parseExerciseListQuery({ q: ["squat", "x"], origin: ["public", "own"] })).toMatchObject({ q: "squat", origin: "public" });
  });

  it("limits the length of the search and strips control characters", () => {
    expect(parseExerciseListQuery({ q: "a".repeat(500) }).q).toHaveLength(EXERCISE_LIBRARY.queryMax);
    expect(parseExerciseListQuery({ q: "a\u0000b\nc" }).q).toBe("a b c");
  });
});

describe("exerciseMatches", () => {
  it("ignores case and accents in both languages", () => {
    expect(exerciseMatches("BULGARA", ["Sentadilla búlgara", "Bulgarian split squat"], "bulgarian-split-squat")).toBe(true);
    expect(exerciseMatches("búlgara", ["Sentadilla bulgara"], "x")).toBe(true);
    expect(exerciseMatches("split squat", ["Sentadilla búlgara", "Bulgarian split squat"], "x")).toBe(true);
  });

  it("needs every word", () => {
    expect(exerciseMatches("press militar", ["Press de banca"], "bench-press")).toBe(false);
  });

  it("treats a hostile text as plain words and never as a pattern", () => {
    for (const hostile of ["100%", "'; DROP TABLE exercises; --", "(a+)+$x", "a,zz)", "<script>"]) {
      expect(exerciseMatches(hostile, ["Press de banca"], "bench-press")).toBe(false);
    }
    // Punctuation alone is not a word: it is read as no search, it never works as a pattern
    for (const symbols of ["%", "_", ".*", "\\", "(((", ")|("]) expect(exerciseMatches(symbols, ["Press de banca"], "bench-press")).toBe(true);
    expect(exerciseMatches("", ["x"], "x")).toBe(true);
    expect(exerciseMatches("   ", ["x"], "x")).toBe(true);
  });
});

describe("paginate", () => {
  const all = Array.from({ length: 45 }, (_, index) => index);
  it("cuts pages of 20", () => {
    expect(paginate(all, 1)).toMatchObject({ page: 1, pages: 3, total: 45 });
    expect(paginate(all, 3).items).toHaveLength(5);
  });
  it("shows the last page for a page past the end and one empty page for no rows", () => {
    expect(paginate(all, 9).page).toBe(3);
    expect(paginate([], 4)).toEqual({ items: [], page: 1, pages: 1, total: 0 });
  });
});

describe("uniqueExerciseSlug", () => {
  it("makes a slug from the name", () => {
    expect(uniqueExerciseSlug("Sentadilla Búlgara!", new Set())).toBe("sentadilla-bulgara");
  });
  it("avoids every visible slug", () => {
    const taken = new Set(["front-squat", "front-squat-2"]);
    expect(uniqueExerciseSlug("Front squat", taken)).toBe("front-squat-3");
  });
  it("stays within the 80 characters of the column", () => {
    const taken = new Set([uniqueExerciseSlug("x".repeat(200), new Set())]);
    expect(uniqueExerciseSlug("x".repeat(200), taken).length).toBeLessThanOrEqual(80);
  });
  it("has a slug for a name with no letters in the slug alphabet", () => {
    expect(uniqueExerciseSlug("***", new Set())).toBe("exercise");
  });
});

describe("ownExerciseInputSchema", () => {
  const valid = { nameEs: "Press", nameEn: "Press", descriptionEs: "", descriptionEn: "", category: "strength", equipment: "" };
  it("accepts a full input and turns empty text into null", () => {
    expect(ownExerciseInputSchema.parse(valid)).toEqual({ nameEs: "Press", nameEn: "Press", descriptionEs: null, descriptionEn: null, category: "strength", equipment: null, defaultMeasure: null, defaultLoadRule: null });
  });
  it("copies the name that is there into the one that is missing", () => {
    expect(ownExerciseInputSchema.parse({ ...valid, nameEs: "", nameEn: "Row" })).toMatchObject({ nameEs: "Row", nameEn: "Row" });
    expect(ownExerciseInputSchema.parse({ ...valid, nameEs: "Remo", nameEn: " " })).toMatchObject({ nameEs: "Remo", nameEn: "Remo" });
  });
  it("needs a name and refuses a name with no letters", () => {
    expect(ownExerciseInputSchema.safeParse({ ...valid, nameEs: "", nameEn: "" }).success).toBe(false);
    expect(ownExerciseInputSchema.safeParse({ ...valid, nameEs: "***" }).success).toBe(false);
  });
  it("respects the column limits", () => {
    expect(ownExerciseInputSchema.safeParse({ ...valid, nameEs: "x".repeat(120) }).success).toBe(true);
    expect(ownExerciseInputSchema.safeParse({ ...valid, nameEs: "x".repeat(121) }).success).toBe(false);
    expect(ownExerciseInputSchema.safeParse({ ...valid, descriptionEs: "x".repeat(2000) }).success).toBe(true);
    expect(ownExerciseInputSchema.safeParse({ ...valid, descriptionEn: "x".repeat(2001) }).success).toBe(false);
  });
  it("refuses a category or an equipment that is not on the list", () => {
    expect(ownExerciseInputSchema.safeParse({ ...valid, category: "power" }).success).toBe(false);
    expect(ownExerciseInputSchema.safeParse({ ...valid, equipment: "x".repeat(81) }).success).toBe(false);
    expect(ownExerciseInputSchema.safeParse({ ...valid, equipment: "trap_bar" }).success).toBe(true);
  });
  it("knows every category of the database", () => {
    for (const category of exerciseCategories) expect(ownExerciseInputSchema.safeParse({ ...valid, category }).success).toBe(true);
  });
});

describe("mergeExerciseInputSchema", () => {
  const a = "00000000-0000-4000-8000-0000000000a1";
  const b = "00000000-0000-4000-8000-0000000000b2";

  it("accepts two different ids with the confirmation", () => {
    expect(mergeExerciseInputSchema.parse({ exerciseId: a, targetId: b, confirm: "yes" })).toEqual({ exerciseId: a, targetId: b, confirm: "yes" });
  });

  it.each([
    ["the same exercise twice", { exerciseId: a, targetId: a, confirm: "yes" }],
    ["no confirmation", { exerciseId: a, targetId: b, confirm: "" }],
    ["another confirmation word", { exerciseId: a, targetId: b, confirm: "true" }],
    ["a malformed id", { exerciseId: "x", targetId: b, confirm: "yes" }],
    ["a missing target", { exerciseId: a, confirm: "yes" }],
  ])("refuses %s", (_label, value) => {
    expect(mergeExerciseInputSchema.safeParse(value).success).toBe(false);
  });
});
