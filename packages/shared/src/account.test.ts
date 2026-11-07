import { describe, expect, it } from "vitest";
import {
  confirmsErasure,
  ERASE_PHRASES,
  eraseRequestSchema,
  erasePhrase,
  exportDocumentSchema,
  exportFileName,
  exportRequestSchema,
  exportTooLargeSchema,
  parseRetryAfter,
} from "./account";

describe("exportFileName", () => {
  it("is the day in UTC and nothing about the person", () => {
    expect(exportFileName(new Date("2026-11-06T23:59:59Z"))).toBe("gym-export-2026-11-06.json");
    expect(exportFileName(new Date("2026-01-02T00:00:00Z"))).toMatch(/^gym-export-\d{4}-\d{2}-\d{2}\.json$/);
  });
});

describe("parseRetryAfter", () => {
  it("reads the seconds of the database error", () => {
    expect(parseRetryAfter("retry_after_seconds=3599")).toBe(3599);
    expect(parseRetryAfter("retry_after_seconds=1")).toBe(1);
  });

  it("returns null for anything else, so a made up text never becomes a header", () => {
    for (const bad of [undefined, null, 5, "", "retry_after_seconds=", "retry_after_seconds=0", "retry_after_seconds=-1", "retry_after_seconds=99999", "retry_after_seconds=12\r\nSet-Cookie: x", "x retry_after_seconds=12", "retry_after_seconds=1e3"]) {
      expect(parseRetryAfter(bad), String(bad)).toBeNull();
    }
  });
});

describe("the phrase that confirms an erasure", () => {
  it("is different in each language and has a fallback", () => {
    expect(erasePhrase("es")).toBe(ERASE_PHRASES.es);
    expect(erasePhrase("en")).toBe(ERASE_PHRASES.en);
    expect(erasePhrase("fr")).toBe(ERASE_PHRASES.en);
  });

  it("accepts the phrase of the language, ignoring case and extra spaces", () => {
    expect(confirmsErasure("ELIMINAR MI CUENTA", "es")).toBe(true);
    expect(confirmsErasure("  eliminar   mi cuenta ", "es")).toBe(true);
    expect(confirmsErasure("delete my account", "en")).toBe(true);
  });

  it("rejects the phrase of the other language, partial phrases, empty text and things that are not text", () => {
    expect(confirmsErasure("DELETE MY ACCOUNT", "es")).toBe(false);
    expect(confirmsErasure("ELIMINAR MI CUENTA", "en")).toBe(false);
    for (const bad of ["", " ", "DELETE", "DELETE MY", "DELETE MY ACCOUNT NOW", "DELETE-MY-ACCOUNT", null, undefined, 1, {}, "DELETE MY ACCOUNT".repeat(20)]) {
      expect(confirmsErasure(bad, "en"), String(bad)).toBe(false);
    }
  });
});

describe("the requests", () => {
  it("asks for the current password in both", () => {
    expect(exportRequestSchema.safeParse({ currentPassword: "secret-value" }).success).toBe(true);
    expect(exportRequestSchema.safeParse({}).success).toBe(false);
    expect(exportRequestSchema.safeParse({ currentPassword: "" }).success).toBe(false);
    expect(exportRequestSchema.safeParse({ currentPassword: "x".repeat(73) }).success).toBe(false);
    expect(eraseRequestSchema.safeParse({ currentPassword: "secret-value", confirmation: "DELETE MY ACCOUNT" }).success).toBe(true);
    expect(eraseRequestSchema.safeParse({ confirmation: "DELETE MY ACCOUNT" }).success).toBe(false);
    expect(eraseRequestSchema.safeParse({ currentPassword: "secret-value" }).success).toBe(false);
  });
});

describe("exportDocumentSchema", () => {
  const doc = { format: "gym-account-export", format_version: 1, exported_at: "2026-11-06T10:00:00Z", user_id: "00000000-0000-4000-8000-000000000001", programs: [] };

  it("accepts the document and keeps what it does not know", () => {
    const parsed = exportDocumentSchema.parse(doc);
    expect(parsed).toHaveProperty("programs");
  });

  it("rejects another format, another version and a missing owner", () => {
    expect(exportDocumentSchema.safeParse({ ...doc, format: "other" }).success).toBe(false);
    expect(exportDocumentSchema.safeParse({ ...doc, format_version: 2 }).success).toBe(false);
    expect(exportDocumentSchema.safeParse({ ...doc, user_id: "x" }).success).toBe(false);
    expect(exportDocumentSchema.safeParse(null).success).toBe(false);
    expect(exportDocumentSchema.safeParse([]).success).toBe(false);
  });
});

describe("exportTooLargeSchema", () => {
  it("recognises the answer of the database for an account that is too big, and nothing else", () => {
    expect(exportTooLargeSchema.safeParse({ format: "gym-account-export-error", error: "export_too_large", reason: "measured", rows: 60000 }).success).toBe(true);
    for (const other of [null, [], {}, { format: "gym-account-export", error: "export_too_large" }, { format: "gym-account-export-error", error: "other" }]) {
      expect(exportTooLargeSchema.safeParse(other).success).toBe(false);
    }
  });
});
