import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), row: { data: null as unknown }, eq: vi.fn(), select: vi.fn(), createClient: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));

import { loadShellPerson, loadShellState } from "./shell-person";

beforeEach(() => {
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: "u1", email: "alex@example.com" } } });
  mocks.eq.mockReset();
  mocks.select.mockReset();
  mocks.row = { data: { display_name: "Alex Rivera", privacy_consent_at: "2026-11-07T10:00:00Z" }, error: null } as never;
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

  it("selects the display name and the consent date and nothing else: no weight, no hide_weight, no health column", async () => {
    await loadShellPerson();
    expect(mocks.select).toHaveBeenCalledTimes(1);
    expect(mocks.select).toHaveBeenCalledWith("display_name, privacy_consent_at");
    expect(JSON.stringify(mocks.select.mock.calls)).not.toMatch(/weight|hide|height|birth|sex|version/i);
  });

  it("is wrapped in the request cache, so the layout read is shared", () => {
    const source = readFileSync(join(import.meta.dirname, "shell-person.ts"), "utf8");
    expect(source).toMatch(/import \{ cache \} from "react"/);
    expect(source).toMatch(/export const loadShellState = cache\(/);
  });

  it("has no name when the profile has none", async () => {
    mocks.row = { data: { display_name: null, privacy_consent_at: "2026-11-07T10:00:00Z" }, error: null } as never;
    expect(await loadShellPerson()).toEqual({ name: null, email: "alex@example.com" });
  });

  it("gives nothing without a session, and never throws", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    expect(await loadShellPerson()).toBeNull();
    mocks.createClient.mockRejectedValue(new Error("down"));
    expect(await loadShellPerson()).toBeNull();
  });
});

describe("the consent state", () => {
  const state = async (row: unknown) => {
    mocks.row = row as never;
    return (await loadShellState()).consent;
  };

  it("is granted when the profile has a consent date", async () => {
    expect(await state({ data: { display_name: "A", privacy_consent_at: "2026-11-07T10:00:00Z" }, error: null })).toBe("granted");
  });

  it("is missing when the date is NULL (an account made from the dashboard)", async () => {
    expect(await state({ data: { display_name: "A", privacy_consent_at: null }, error: null })).toBe("missing");
  });

  it("is unknown, never granted, when the row cannot be read", async () => {
    expect(await state({ data: null, error: { code: "08006" } })).toBe("unknown");
    expect(await state({ data: { display_name: "A", privacy_consent_at: null }, error: { code: "08006" } })).toBe("unknown");
    expect(await state({ data: null, error: null })).toBe("unknown");
  });

  it("is unknown for a value that is not a date text", async () => {
    for (const value of [undefined, 0, true, "", {}]) {
      expect(await state({ data: { display_name: "A", privacy_consent_at: value }, error: null })).toBe("unknown");
    }
  });

  it("is signed_out for the error of a missing session, and unknown for any other failure of getUser", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { name: "AuthSessionMissingError", message: "Auth session missing!" } });
    expect((await loadShellState()).consent).toBe("signed_out");
    for (const error of [{ name: "AuthRetryableFetchError", message: "fetch failed" }, { name: "AuthApiError", message: "invalid JWT" }, { name: "Error", message: "boom" }]) {
      mocks.getUser.mockResolvedValue({ data: { user: null }, error });
      expect(await loadShellState()).toEqual({ person: null, consent: "unknown" });
    }
  });

  it("is signed_out without a session and unknown when the client cannot be made", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    expect((await loadShellState()).consent).toBe("signed_out");
    mocks.createClient.mockRejectedValue(new Error("down"));
    expect(await loadShellState()).toEqual({ person: null, consent: "unknown" });
  });
});
