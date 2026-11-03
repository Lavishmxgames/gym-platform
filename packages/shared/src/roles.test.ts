import { describe, expect, it } from "vitest";
import { roleSchema } from "./roles";

describe("roleSchema", () => {
  it("accepts the three known roles", () => {
    for (const role of ["user", "coach", "admin"]) {
      expect(roleSchema.parse(role)).toBe(role);
    }
  });

  it("rejects unknown roles", () => {
    expect(roleSchema.safeParse("owner").success).toBe(false);
  });
});
