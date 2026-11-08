import { describe, expect, it } from "vitest";
import { APP_NAV_ITEMS, currentNavId } from "./app-nav";

describe("currentNavId", () => {
  it("marks Today only on the dashboard itself", () => {
    expect(currentNavId("/app")).toBe("today");
    expect(currentNavId("/app/")).toBe("today");
  });

  it("keeps the section of a page inside it", () => {
    expect(currentNavId("/app/programs")).toBe("programs");
    expect(currentNavId("/app/programs/11111111-1111-4111-8111-111111111111")).toBe("programs");
    expect(currentNavId("/app/log/11111111-1111-4111-8111-111111111111")).toBe("programs");
    expect(currentNavId("/app/progress/11111111-1111-4111-8111-111111111111")).toBe("progress");
    expect(currentNavId("/app/maxes")).toBe("progress");
    expect(currentNavId("/app/check-in")).toBe("checkIn");
    expect(currentNavId("/app/account")).toBe("account");
    expect(currentNavId("/app/settings")).toBe("account");
  });

  it("does not match a longer name that only starts the same", () => {
    expect(currentNavId("/app/programsx")).toBeNull();
    expect(currentNavId("/privacy")).toBeNull();
  });

  it("gives every item a different route", () => {
    expect(new Set(APP_NAV_ITEMS.map((item) => item.href)).size).toBe(APP_NAV_ITEMS.length);
  });
});
