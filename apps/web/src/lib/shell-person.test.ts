import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), row: { data: null as unknown }, eq: vi.fn(), select: vi.fn(), createClient: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));

import { loadShellPerson } from "./shell-person";

beforeEach(() => {
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: "u1", email: "alex@example.com" } } });
  mocks.eq.mockReset();
  mocks.select.mockReset();
  mocks.row.data = { display_name: "Alex Rivera" };
  mocks.createClient.mockReset().mockResolvedValue({
    auth: { getUser: mocks.getUser },
    from: () => {
      const builder = {
        select: (...args: unknown[]) => {
          mocks.select(...args);
          return builder;
        },
        eq: (...args: unknown[]) => {
          mocks.eq(...args);
          return builder;
        },
        maybeSingle: async () => mocks.row,
      };
      return builder;
    },
  });
});

describe("the person of the top bar", () => {
  it("reads the own display name and the email, filtered by the own id", async () => {
    expect(await loadShellPerson()).toEqual({ name: "Alex Rivera", email: "alex@example.com" });
    expect(mocks.eq).toHaveBeenCalledWith("id", "u1");
  });

  it("selects display_name and nothing else: no weight, no hide_weight, no health column", async () => {
    await loadShellPerson();
    expect(mocks.select).toHaveBeenCalledTimes(1);
    expect(mocks.select).toHaveBeenCalledWith("display_name");
    expect(JSON.stringify(mocks.select.mock.calls)).not.toMatch(/weight|hide|height|birth|sex|consent/i);
  });

  it("is wrapped in the request cache, so the layout read is shared", () => {
    const source = readFileSync(join(import.meta.dirname, "shell-person.ts"), "utf8");
    expect(source).toMatch(/import \{ cache \} from "react"/);
    expect(source).toMatch(/export const loadShellPerson = cache\(/);
  });

  it("has no name when the profile has none or cannot be read", async () => {
    mocks.row.data = null;
    expect(await loadShellPerson()).toEqual({ name: null, email: "alex@example.com" });
  });

  it("gives nothing without a session, and never throws", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    expect(await loadShellPerson()).toBeNull();
    mocks.createClient.mockRejectedValue(new Error("down"));
    expect(await loadShellPerson()).toBeNull();
  });
});
