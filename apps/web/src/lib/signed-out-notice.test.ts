import { describe, expect, it } from "vitest";
import { isSignedOutEverywhere } from "./signed-out-notice";

describe("the signed out notice of the login page", () => {
  it("believes only the exact value", () => {
    expect(isSignedOutEverywhere("all")).toBe(true);
    for (const value of [undefined, "", "1", "ALL", "all ", ["all"], "<b>all</b>"]) expect(isSignedOutEverywhere(value)).toBe(false);
  });
});
