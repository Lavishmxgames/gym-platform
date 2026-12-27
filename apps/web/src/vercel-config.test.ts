import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("vercel.json", () => {
  it("pins the function region to Frankfurt, as the privacy notice states", () => {
    const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")) as { regions?: string[] };
    expect(config.regions).toEqual(["fra1"]);
  });

  it("skips document only builds and never deploys a docs branch (issue 158)", () => {
    const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")) as { ignoreCommand?: string; git?: { deploymentEnabled?: unknown } };
    // The path is relative to the Root Directory, apps/web
    expect(config.ignoreCommand).toBe("node ../../scripts/vercel-ignore-build.mjs");
    expect(existsSync(new URL("../../../scripts/vercel-ignore-build.mjs", import.meta.url))).toBe(true);
    // Only docs branches: main and every other branch keep deploying
    expect(config.git?.deploymentEnabled).toEqual({ "docs/**": false });
  });
});
