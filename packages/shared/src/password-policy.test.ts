import { describe, expect, it } from "vitest";
import {
  checkPassword,
  contextTerms,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordIssueOf,
  utf8ByteLength,
} from "./password-policy";
import { credentialsSchema, newPasswordSchemaFor } from "./auth";

const good = "purple otters bake bread";

describe("password policy", () => {
  it("accepts a phrase with spaces and does not ask for character types", () => {
    expect(checkPassword(good)).toBeNull();
    expect(checkPassword("alllowercaseletterswithoutdigits")).toBeNull();
  });

  it("counts the minimum in characters, at the boundary", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(15);
    expect(checkPassword("kqzvwxjmbtrghdp".slice(0, 14))).toBe("too_short");
    expect(checkPassword("kqzvwxjmbtrghdp")).toBeNull();
    expect(checkPassword("")).toBe("too_short");
  });

  it("counts characters and not UTF-16 units, so emoji are one character each", () => {
    // 14 emoji are 28 UTF-16 units but 14 characters, one short
    expect(checkPassword("🦊🌵🍋🎻🚲🧩🌊🪁🍄🔔🧲🪐🍇🥁")).toBe("too_short");
    expect(checkPassword("🦊🌵🍋🎻🚲🧩🌊🪁🍄🔔🧲🪐🍇🥁🛶")).toBeNull();
  });

  it("refuses more than 72 bytes and accepts exactly 72", () => {
    expect(PASSWORD_MAX_LENGTH).toBe(72);
    const distinct = "abcdefghijklmnopqrstuvwxyz".repeat(3).split("").reverse().join("").slice(0, 72);
    expect(utf8ByteLength(distinct)).toBe(72);
    expect(checkPassword(distinct + "x")).toBe("too_long");
    expect(checkPassword("é".repeat(36) + "")).toBe("repetitive");
    // 2 bytes each: 36 accented letters fit, a 37th does not, whatever the character count
    const accents = Array.from("áéíóúñüàèìòùâêîôûäëïöü").join("");
    expect(utf8ByteLength(accents + accents.slice(0, 14))).toBe(72);
    expect(checkPassword(accents + accents.slice(0, 14))).toBeNull();
    expect(checkPassword(accents + accents.slice(0, 15))).toBe("too_long");
  });

  it("does not trim and does not change the text", () => {
    expect(checkPassword("    " + "kqzv wxjm bt")).toBeNull();
    const parsed = newPasswordSchemaFor().parse({ password: "  spaced out phrase  ", confirm: "  spaced out phrase  " });
    expect(parsed.password).toBe("  spaced out phrase  ");
  });

  it("allows Unicode text from any language", () => {
    expect(checkPassword("маленькая лодка плывёт")).toBeNull();
    expect(checkPassword("春の小川はさらさら行くよ今日も元気に歩こう")).toBeNull();
    expect(checkPassword("el murciélago habló quedito")).toBeNull();
  });

  it("refuses a known guess, with decoration around it", () => {
    for (const bad of ["correcthorsebatterystaple", "Correct Horse Battery Staple", "password123456789", "P@ssword-Password", "mipassword1234567", "qwertyuiopasdfgh", "contraseña12345678", "iloveyouiloveyou99"]) {
      expect(checkPassword(bad), bad).toBe("common");
    }
  });

  it("refuses repeated units and runs", () => {
    for (const bad of ["aaaaaaaaaaaaaaaa", "abababababababab", "123123123123123123", "1234567890123456", "abcdefghijklmnopq", "9876543210987654"]) {
      expect(checkPassword(bad), bad).toBe("repetitive");
    }
  });

  it("refuses the email, the name and the app inside the password", () => {
    const context = { email: "Lucia.Mendez@example.com", displayName: "Lucía Méndez Ortiz" };
    expect(checkPassword("my-luciamendez-2026-ok", context)).toBe("context");
    expect(checkPassword("blue bridge mendez fox", context)).toBe("context");
    expect(checkPassword("lucía is my name plus more", context)).toBe("context");
    expect(checkPassword("welcome to gym-platform now", {})).toBe("context");
    expect(checkPassword("j0hn-sm1th-and-a-long-walk", { displayName: "John Smith" })).toBe("context");
    expect(checkPassword(good, context)).toBeNull();
  });

  it("ignores words shorter than 4 characters in the context", () => {
    expect(contextTerms({ email: "al@example.com", displayName: "Al Bo" })).not.toContain("al");
    expect(checkPassword("purple otters bake bread", { email: "bo@example.com", displayName: "Al Bo" })).toBeNull();
  });
});

describe("password policy in the schemas", () => {
  it("sign up refuses a weak password, with the code of the problem", () => {
    const short = credentialsSchema.safeParse({ email: "a@b.co", password: "short" });
    expect(short.success).toBe(false);
    if (!short.success) expect(passwordIssueOf(short.error)).toBe("too_short");
    const email = credentialsSchema.safeParse({ email: "marcela@example.com", password: "my marcela password 1" });
    expect(email.success).toBe(false);
    if (!email.success) expect(passwordIssueOf(email.error)).toBe("context");
    expect(credentialsSchema.safeParse({ email: "marcela@example.com", password: good }).success).toBe(true);
  });

  it("a bad email is not a password problem", () => {
    const bad = credentialsSchema.safeParse({ email: "nope", password: good });
    expect(bad.success).toBe(false);
    if (!bad.success) expect(passwordIssueOf(bad.error)).toBeNull();
  });

  it("the new password form needs both fields equal and uses the context", () => {
    const schema = newPasswordSchemaFor({ displayName: "Marcela" });
    expect(schema.safeParse({ password: good, confirm: good }).success).toBe(true);
    expect(schema.safeParse({ password: good, confirm: good + "x" }).success).toBe(false);
    expect(schema.safeParse({ password: "marcela likes a long walk", confirm: "marcela likes a long walk" }).success).toBe(false);
  });
});
