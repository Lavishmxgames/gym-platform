import { describe, expect, it } from "vitest";


import { initialsOf, labelOf } from "./person-label";

describe("the avatar of the top bar", () => {
  it("takes the first letters of the first two words of the name, in capitals", () => {
    expect(initialsOf({ name: "Alex Rivera", email: null })).toBe("AR");
    expect(initialsOf({ name: "  maría   del  carmen ", email: null })).toBe("MD");
    expect(initialsOf({ name: "Alex", email: "z@example.com" })).toBe("A");
  });

  it("falls back to the first letter of the email, and to nothing", () => {
    expect(initialsOf({ name: null, email: "sam@example.com" })).toBe("S");
    expect(initialsOf({ name: "  ", email: "sam@example.com" })).toBe("S");
    expect(initialsOf({ name: null, email: null })).toBeNull();
    expect(initialsOf(null)).toBeNull();
  });

  it("keeps a letter outside the basic plane whole", () => {
    expect(initialsOf({ name: "Ñandú", email: null })).toBe("Ñ");
    expect(initialsOf({ name: "𝒜lex", email: null })).toBe("𝒜");
  });

  it("never gives more than two code points, in capitals without a locale (a Turkish browser and the server agree)", () => {
    expect(initialsOf({ name: "ışık İnci", email: null })).toBe("Iİ");
    expect(initialsOf({ name: "ßeta", email: null })).toBe("SS");
    expect(Array.from(initialsOf({ name: "ßeta ßeta", email: null }) ?? "")).toHaveLength(2);
    expect(initialsOf({ name: "Alex Rivera Díaz", email: null })).toBe("AR");
  });

  it("drops bidi, zero width and control characters from the label and the initials", () => {
    const rlo = "\u202E";
    expect(labelOf({ name: `${rlo}Alex${rlo}`, email: null })).toBe("Alex");
    expect(initialsOf({ name: `${rlo}Alex Rivera`, email: null })).toBe("AR");
    expect(initialsOf({ name: "\u200BAlex\u200B \u200DRivera", email: null })).toBe("AR");
    expect(labelOf({ name: "Al\u0000ex\u0007", email: null })).toBe("Alex");
    expect(labelOf({ name: "\u200B\u202E", email: "sam@example.com" })).toBe("sam@example.com");
    expect(initialsOf({ name: "\u200B", email: "sam@example.com" })).toBe("S");
    expect(initialsOf({ name: "\u200B", email: null })).toBeNull();
  });

  it("keeps an emoji whole as one code point", () => {
    expect(initialsOf({ name: "🏋️ Alex", email: null })).toBe("🏋A");
    expect(labelOf({ name: "Alex 💪", email: null })).toBe("Alex 💪");
  });

  it("labels the person with the name, or the email when there is no name", () => {
    expect(labelOf({ name: " Alex ", email: "a@example.com" })).toBe("Alex");
    expect(labelOf({ name: "", email: "a@example.com" })).toBe("a@example.com");
    expect(labelOf({ name: null, email: null })).toBeNull();
    expect(labelOf(null)).toBeNull();
  });
});
