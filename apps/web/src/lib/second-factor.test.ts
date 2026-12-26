import { describe, expect, it } from "vitest";
import { afterChallengePath, aalOf, assuranceOf, challengeHref, needsChallenge, qrImageSource, SECOND_FACTOR_PATH, stripLocale, TWO_FACTOR_ACCOUNT_PATH, verifiedTotpFactors } from "./second-factor";

const verified = { id: "f1", factor_type: "totp", status: "verified" };
const unverified = { id: "f2", factor_type: "totp", status: "unverified" };

describe("what the session says", () => {
  it("counts only verified totp factors", () => {
    expect(verifiedTotpFactors({ factors: [verified, unverified, { factor_type: "phone", status: "verified" }] })).toHaveLength(1);
    for (const user of [null, undefined, {}, { factors: "x" }, { factors: null }, { factors: [null, 1, "a"] }]) expect(verifiedTotpFactors(user as never)).toEqual([]);
  });

  it("reads only aal1 and aal2 from the claims, anything else is unknown", () => {
    expect(aalOf({ aal: "aal2" })).toBe("aal2");
    expect(aalOf({ aal: "aal1" })).toBe("aal1");
    for (const claims of [null, undefined, {}, { aal: "AAL2" }, { aal: 2 }, { aal: "aal3" }, "aal2"]) expect(aalOf(claims)).toBeNull();
  });

  it("asks for the code only with a verified factor and a session at aal1", () => {
    expect(needsChallenge(assuranceOf({ factors: [verified] }, { aal: "aal1" }))).toBe(true);
    expect(needsChallenge(assuranceOf({ factors: [verified] }, { aal: "aal2" }))).toBe(false);
    expect(needsChallenge(assuranceOf({ factors: [unverified] }, { aal: "aal1" }))).toBe(false);
    expect(needsChallenge(assuranceOf({ factors: [] }, { aal: "aal1" }))).toBe(false);
    // An unreadable level does not lock the screens: the database refuses the coach and admin paths either way
    expect(needsChallenge(assuranceOf({ factors: [verified] }, null))).toBe(false);
    expect(needsChallenge(null)).toBe(false);
  });
});

describe("where to go after the code", () => {
  it("strips the language and keeps paths inside the app", () => {
    expect(stripLocale("/es/app/log")).toBe("/app/log");
    expect(stripLocale("/en")).toBe("/");
    expect(stripLocale("/app/log")).toBe("/app/log");
    expect(afterChallengePath("/es/app/account?reset=1")).toBe("/app/account?reset=1");
    expect(afterChallengePath("/app/log")).toBe("/app/log");
  });

  it.each(["//evil.example", "https://evil.example", "/\\evil.example", "/\t/evil.example", "javascript:alert(1)", "/login", "/appx", "/application", "", null, undefined, 5, {}])("sends %j to the home of the app", (input) => {
    expect(afterChallengePath(input)).toBe("/app");
  });

  it("builds the challenge address with a safe next", () => {
    expect(challengeHref("/es/app/account")).toEqual({ pathname: SECOND_FACTOR_PATH, query: { next: "/app/account" } });
    expect(challengeHref("//evil.example").query.next).toBe("/app");
    expect(TWO_FACTOR_ACCOUNT_PATH).toBe("/app/account/two-factor");
  });
});

describe("the QR code", () => {
  it("takes a data URL of an SVG, or the SVG text, and nothing else", () => {
    expect(qrImageSource("data:image/svg+xml;utf-8,<svg></svg>")).toBe("data:image/svg+xml;utf-8,<svg></svg>");
    expect(qrImageSource("<svg></svg>")).toBe("data:image/svg+xml;utf-8,<svg></svg>");
    for (const value of ["", "javascript:alert(1)", "data:text/html,<script>1</script>", "https://evil.example/x.svg", null, 5, "x".repeat(20001)]) expect(qrImageSource(value)).toBeNull();
  });
});
