import { describe, expect, it } from "vitest";
import { factorIdSchema, factorLabelSchema, MAX_VERIFIED_FACTORS, mfaChallengeSchema, mfaConfirmSchema, RECOMMENDED_FACTORS, requiresSecondFactor, totpCodeSchema } from "./mfa";

const ID = "11111111-1111-4111-8111-111111111111";

describe("totpCodeSchema", () => {
  it.each([
    ["123456", "123456"],
    [" 123 456 ", "123456"],
    ["123-456", "123456"],
  ])("accepts %j as %s", (input, expected) => {
    expect(totpCodeSchema.parse(input)).toBe(expected);
  });

  it.each(["", "12345", "1234567", "12345a", "١٢٣٤٥٦", "123456\n7", "1".repeat(40), "' OR 1=1", "12.456"])("refuses %j", (input) => {
    expect(totpCodeSchema.safeParse(input).success).toBe(false);
  });

  it("refuses what is not text", () => {
    for (const value of [123456, null, undefined, ["123456"], { a: 1 }]) expect(totpCodeSchema.safeParse(value).success).toBe(false);
  });
});

describe("factorIdSchema", () => {
  it("accepts a UUID and refuses anything else", () => {
    expect(factorIdSchema.safeParse(ID).success).toBe(true);
    for (const value of ["not-a-uuid", "' OR '1'='1", "../../etc/passwd", "", ID + "x", "[]"]) expect(factorIdSchema.safeParse(value).success).toBe(false);
  });
});

describe("factorLabelSchema", () => {
  it("trims, keeps accents and refuses empty, long and control characters", () => {
    expect(factorLabelSchema.parse("  Móvil de casa ")).toBe("Móvil de casa");
    expect(factorLabelSchema.safeParse("   ").success).toBe(false);
    expect(factorLabelSchema.safeParse("x".repeat(33)).success).toBe(false);
    expect(factorLabelSchema.safeParse("a\u0000b").success).toBe(false);
    expect(factorLabelSchema.safeParse("a\nb").success).toBe(false);
  });
});

describe("the forms", () => {
  it("confirm needs both a UUID and a code", () => {
    expect(mfaConfirmSchema.safeParse({ factorId: ID, code: "123 456" }).success).toBe(true);
    expect(mfaConfirmSchema.safeParse({ factorId: "x", code: "123456" }).success).toBe(false);
    expect(mfaConfirmSchema.safeParse({ factorId: ID, code: "12" }).success).toBe(false);
  });

  it("challenge may leave the factor out, and when it is there it is a UUID", () => {
    expect(mfaChallengeSchema.safeParse({ code: "123456" }).success).toBe(true);
    expect(mfaChallengeSchema.safeParse({ factorId: "x", code: "123456" }).success).toBe(false);
  });
});

describe("who must have a second factor", () => {
  it("is coach and admin, never an athlete, and fails closed to not required for unknown input", () => {
    expect(requiresSecondFactor("coach")).toBe(true);
    expect(requiresSecondFactor("admin")).toBe(true);
    expect(requiresSecondFactor("user")).toBe(false);
    for (const value of [null, undefined, "", "root", "ADMIN"]) expect(requiresSecondFactor(value)).toBe(false);
  });

  it("recommends two factors and allows at least that many", () => {
    expect(RECOMMENDED_FACTORS).toBe(2);
    expect(MAX_VERIFIED_FACTORS).toBeGreaterThanOrEqual(RECOMMENDED_FACTORS);
  });
});
