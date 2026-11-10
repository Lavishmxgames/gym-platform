import { describe, expect, it } from "vitest";
import { exerciseMatches, ownExerciseInputSchema, parseExerciseListQuery } from "./index";

describe("unsafe characters", () => {
  const valid = { nameEs: "Press", nameEn: "Press", descriptionEs: "", descriptionEn: "", category: "strength", equipment: "" };
  const unsafe = [
    ["NUL", "a\u0000b"],
    ["a bidirectional override (U+202E)", "a‮b"],
    ["a zero width space (U+200B)", "a​b"],
    ["a lone high surrogate", "a\ud800b"],
    ["a lone low surrogate", "a\udc00b"],
  ] as const;

  it.each(unsafe)("refuses %s in a name and in a description", (_label, value) => {
    expect(ownExerciseInputSchema.safeParse({ ...valid, nameEs: value }).success).toBe(false);
    expect(ownExerciseInputSchema.safeParse({ ...valid, nameEn: value }).success).toBe(false);
    expect(ownExerciseInputSchema.safeParse({ ...valid, descriptionEs: value }).success).toBe(false);
    expect(ownExerciseInputSchema.safeParse({ ...valid, descriptionEn: value }).success).toBe(false);
  });

  it("refuses a line break in a name but keeps the ones of a description", () => {
    expect(ownExerciseInputSchema.safeParse({ ...valid, nameEs: "Press\nde banca" }).success).toBe(false);
    expect(ownExerciseInputSchema.safeParse({ ...valid, nameEn: "Press\r\nbench" }).success).toBe(false);
    const parsed = ownExerciseInputSchema.parse({ ...valid, descriptionEs: "Line one\nLine two" });
    expect(parsed.descriptionEs).toBe("Line one\nLine two");
  });

  it("accepts an emoji, a valid surrogate pair", () => {
    expect(ownExerciseInputSchema.safeParse({ ...valid, nameEs: "Press 💪" }).success).toBe(true);
  });

  it("strips them from the search text", () => {
    expect(parseExerciseListQuery({ q: "pre\u0000ss" }).q).toBe("pre ss");
    expect(parseExerciseListQuery({ q: "pre‮ss" }).q).toBe("press");
    expect(parseExerciseListQuery({ q: "pre​ss" }).q).toBe("press");
    expect(parseExerciseListQuery({ q: "pre\ud800ss" }).q).toBe("press");
    expect(parseExerciseListQuery({ q: "a\nb" }).q).toBe("a b");
  });

  it("never leaves half of a surrogate pair when the search is cut", () => {
    expect(parseExerciseListQuery({ q: `${"a".repeat(79)}💪` }).q).toBe("a".repeat(79));
  });
});

describe("exerciseMatches with long names", () => {
  it("finds a word of the English name after a Spanish name of 110 characters or more", () => {
    const long = `${"sentadilla ".repeat(10)}fin`;
    expect(long.length).toBeGreaterThanOrEqual(110);
    expect(exerciseMatches("hacksquat", [long, "Hack squat hacksquat"], "x")).toBe(true);
    expect(exerciseMatches("fin hacksquat", [long, "Hack squat hacksquat"], "x")).toBe(true);
  });
});
