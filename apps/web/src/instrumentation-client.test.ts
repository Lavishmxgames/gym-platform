import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

describe("instrumentation-client", () => {
  it("turns Zod jitless on so the browser never probes new Function", async () => {
    vi.resetModules();
    const probe = vi.spyOn(globalThis, "Function");
    await import("./instrumentation-client");
    const schema = z.object({ a: z.string() });
    expect(schema.safeParse({ a: "x" }).success).toBe(true);
    expect(schema.safeParse({ a: 1 }).success).toBe(false);
    expect(z.config().jitless).toBe(true);
    expect(probe).not.toHaveBeenCalled();
    probe.mockRestore();
  });
});
