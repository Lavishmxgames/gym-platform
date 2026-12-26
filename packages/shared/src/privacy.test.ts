import { describe, expect, it } from "vitest";
import {
  EU_COUNTRIES,
  isPrivacyMarker,
  PRIVACY_CONTACT,
  PRIVACY_CONTROLLER,
  PRIVACY_EMAIL_PROVIDER,
  PRIVACY_FACTS,
  PRIVACY_NOTICE_UPDATED,
  PRIVACY_NOTICE_VERSION,
  privacyConsentSchema,
  privacySectionOrder,
} from "./privacy";

describe("the version of the notice", () => {
  it("is a real date, as the database requires, and the update is not older than the version", () => {
    for (const value of [PRIVACY_NOTICE_VERSION, PRIVACY_NOTICE_UPDATED]) {
      expect(value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10)).toBe(value);
    }
    expect(PRIVACY_NOTICE_UPDATED >= PRIVACY_NOTICE_VERSION).toBe(true);
  });

  it("is at least the version that describes the erasure log (ADR 0042, 2026-12-26)", () => {
    expect(PRIVACY_NOTICE_VERSION >= "2026-12-26").toBe(true);
  });
});

describe("the email provider", () => {
  // The notice names who receives data. The same value goes into the Spanish and the English text, so it is a bare name
  it("is Brevo, the SMTP provider that sends the authentication emails", () => {
    expect(PRIVACY_EMAIL_PROVIDER).toBe("Brevo");
    expect(PRIVACY_FACTS.emailProvider).toBe(PRIVACY_EMAIL_PROVIDER);
  });
});

describe("the consent checkbox", () => {
  it("only accepts a ticked box", () => {
    expect(privacyConsentSchema.safeParse("on").success).toBe(true);
    for (const value of [null, undefined, "", "off", "true", "1", true, false]) expect(privacyConsentSchema.safeParse(value).success).toBe(false);
  });
});

describe("the order of the sections", () => {
  it("puts the RGPD first for every member state and Mexico first otherwise", () => {
    expect(EU_COUNTRIES).toHaveLength(27);
    for (const code of EU_COUNTRIES) expect(privacySectionOrder(code)).toEqual(["eu", "mx"]);
    for (const code of ["MX", "US", "AR", "GB", "CH", "NO", "", "XX", "ESP"]) expect(privacySectionOrder(code)).toEqual(["mx", "eu"]);
  });

  it("defaults to Mexico first without a country and ignores case and spaces", () => {
    expect(privacySectionOrder(null)).toEqual(["mx", "eu"]);
    expect(privacySectionOrder(undefined)).toEqual(["mx", "eu"]);
    expect(privacySectionOrder(" de ")).toEqual(["eu", "mx"]);
  });
});

describe("the markers of the facts that are still unknown", () => {
  it("are recognised as markers", () => {
    for (const marker of ["[CONTACTO / CONTACT]", "[RESPONSABLE]", "[PROVEEDOR CORREO]", "privacidad@tu-dominio.com", " PRIVACIDAD@Tu-Dominio.com "]) expect(isPrivacyMarker(marker)).toBe(true);
    expect(isPrivacyMarker("privacidad@example.org")).toBe(false);
  });

  // Normal CI skips this. Set PRIVACY_NOTICE_FINAL=1 on the day the notice goes to the real people: it then fails while
  // any marker is left, and the message names which one
  it.skipIf(process.env.PRIVACY_NOTICE_FINAL !== "1")("are all replaced when PRIVACY_NOTICE_FINAL=1", () => {
    const left = Object.entries({ PRIVACY_CONTACT, PRIVACY_CONTROLLER, PRIVACY_EMAIL_PROVIDER })
      .filter(([, value]) => isPrivacyMarker(value))
      .map(([name, value]) => `${name} is still ${value}`);
    expect(left).toEqual([]);
  });
});
