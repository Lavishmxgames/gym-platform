import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("vercel.json", () => {
  it("pins the function region to Frankfurt, as the privacy notice states", () => {
    const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")) as { regions?: string[] };
    expect(config.regions).toEqual(["fra1"]);
  });
});
