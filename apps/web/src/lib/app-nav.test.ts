import { describe, expect, it } from "vitest";
import { APP_NAV_ITEMS, appNavItems, currentNavId, currentSectionId, isAccountPath, NUTRITION_NAV_ITEM } from "./app-nav";

describe("currentNavId", () => {
  it("marks Today only on the dashboard itself", () => {
    expect(currentNavId("/app")).toBe("today");
    expect(currentNavId("/app/")).toBe("today");
  });

  it("keeps the section of a page inside it", () => {
    expect(currentNavId("/app/programs")).toBe("programs");
    expect(currentNavId("/app/programs/11111111-1111-4111-8111-111111111111")).toBe("programs");
    for (const path of ["/app/programs/exercises", "/app/programs/exercises/new", "/app/programs/exercises/11111111-1111-4111-8111-111111111111", "/app/programs/exercises/11111111-1111-4111-8111-111111111111/edit"]) {
      expect(currentNavId(path)).toBe("programs");
    }
    // History (issue 152) hangs from /app/programs, so Routines stays the active item
    expect(currentNavId("/app/programs/history")).toBe("programs");
    expect(currentNavId("/app/programs/history/")).toBe("programs");
    expect(currentNavId("/app/log/11111111-1111-4111-8111-111111111111")).toBe("programs");
    expect(currentNavId("/app/progress/11111111-1111-4111-8111-111111111111")).toBe("progress");
    expect(currentNavId("/app/maxes")).toBe("progress");
    expect(currentNavId("/app/check-in")).toBe("checkIn");
  });

  it("has four entries, and My account is not one of them: no entry is current on the account page", () => {
    expect(APP_NAV_ITEMS.map((item) => item.id)).toEqual(["today", "programs", "progress", "checkIn"]);
    expect(currentNavId("/app/account")).toBeNull();
    expect(currentNavId("/app/settings")).toBeNull();
  });

  it("knows the account page for the top bar and the white surface", () => {
    expect(isAccountPath("/app/account")).toBe(true);
    expect(isAccountPath("/app/account/")).toBe(true);
    expect(isAccountPath("/app/settings")).toBe(true);
    expect(isAccountPath("/app/accountx")).toBe(false);
    expect(isAccountPath("/app/programs")).toBe(false);
    expect(currentSectionId("/app/account")).toBe("account");
    expect(currentSectionId("/app/progress/abc")).toBe("progress");
    expect(currentSectionId("/privacy")).toBeNull();
  });

  it("does not match a longer name that only starts the same", () => {
    expect(currentNavId("/app/programsx")).toBeNull();
    expect(currentNavId("/privacy")).toBeNull();
  });

  it("gives every item a different route", () => {
    expect(new Set(APP_NAV_ITEMS.map((item) => item.href)).size).toBe(APP_NAV_ITEMS.length);
  });
});

describe("the nutrition entry (issue 209, ADR 0029)", () => {
  it("is not in the list of the four sections, so nothing can draw it by looping over that list", () => {
    expect(APP_NAV_ITEMS.map((item) => item.id)).not.toContain("nutrition");
  });

  it("is added only when nutrition is on, and last", () => {
    expect(appNavItems(false).map((item) => item.id)).toEqual(["today", "programs", "progress", "checkIn"]);
    expect(appNavItems(true).map((item) => item.id)).toEqual(["today", "programs", "progress", "checkIn", "nutrition"]);
    expect(NUTRITION_NAV_ITEM.href).toBe("/app/nutrition");
  });

  it("owns the pages under /app/nutrition and nothing that only starts the same", () => {
    expect(currentNavId("/app/nutrition")).toBe("nutrition");
    expect(currentNavId("/app/nutrition/targets")).toBe("nutrition");
    expect(currentNavId("/app/nutrition/targets/")).toBe("nutrition");
    expect(currentNavId("/app/nutritionx")).toBeNull();
    expect(currentSectionId("/app/nutrition/targets")).toBe("nutrition");
  });

  it("keeps a different route from every other entry", () => {
    const all = appNavItems(true);
    expect(new Set(all.map((item) => item.href)).size).toBe(all.length);
  });
});
