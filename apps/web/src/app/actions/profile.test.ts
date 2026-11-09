import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const select = vi.fn();
  const eq = vi.fn<(column: string, value: string) => { select: typeof select }>(() => ({ select }));
  const update = vi.fn<(values: Record<string, unknown>) => { eq: typeof eq }>(() => ({ eq }));
  const from = vi.fn<(table: string) => { update: typeof update }>(() => ({ update }));
  return { select, eq, update, from, getUser: vi.fn(), redirect: vi.fn() };
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: mocks.getUser }, from: mocks.from }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));

import { saveProfileAction } from "./profile";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const valid = { displayName: "Alice", locale: "en", weightUnit: "lb", distanceUnit: "mi", timeZone: "America/New_York" };

beforeEach(() => {
  for (const mock of [mocks.select, mocks.eq, mocks.update, mocks.from, mocks.getUser, mocks.redirect]) mock.mockClear();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mocks.select.mockResolvedValue({ data: [{ id: "user-1" }], error: null });
});

describe("saveProfileAction", () => {
  it("rejects invalid input without touching the database", async () => {
    for (const bad of [
      { ...valid, locale: "fr" },
      { ...valid, weightUnit: "st" },
      { ...valid, timeZone: "Mars/Olympus" },
      { ...valid, displayName: "x".repeat(61) },
    ]) {
      expect(await saveProfileAction({}, form(bad))).toEqual({ error: "invalid_input" });
    }
    expect(await saveProfileAction({}, new FormData())).toEqual({ error: "invalid_input" });
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("sends the person to login when there is no valid session", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { message: "expired" } });
    await saveProfileAction({}, form(valid));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("updates only the own row and only the settings columns", async () => {
    await saveProfileAction({}, form(valid));
    expect(mocks.from).toHaveBeenCalledWith("profiles");
    expect(mocks.update).toHaveBeenCalledWith({
      display_name: "Alice",
      locale: "en",
      weight_unit: "lb",
      distance_unit: "mi",
      timezone: "America/New_York",
      hide_weight: false,
    });
    expect(mocks.eq).toHaveBeenCalledWith("id", "user-1");
  });

  it("saves the choice to hide the weight from the checkbox, and shows it again when it is cleared", async () => {
    await saveProfileAction({}, form({ ...valid, hideWeight: "on" }));
    expect(mocks.update.mock.calls[0]?.[0]).toMatchObject({ hide_weight: true });
    await saveProfileAction({}, form(valid));
    expect(mocks.update.mock.calls[1]?.[0]).toMatchObject({ hide_weight: false });
    // Only the checkbox value counts, anything else is not a yes
    await saveProfileAction({}, form({ ...valid, hideWeight: "true" }));
    expect(mocks.update.mock.calls[2]?.[0]).toMatchObject({ hide_weight: false });
  });

  it("never sends a role or an identity, even when the form carries them", async () => {
    await saveProfileAction({}, form({ ...valid, role: "admin", id: "someone-else" }));
    const sent = mocks.update.mock.calls[0]?.[0] ?? {};
    expect(sent).not.toHaveProperty("role");
    expect(sent).not.toHaveProperty("id");
    expect(mocks.eq).toHaveBeenCalledWith("id", "user-1");
  });

  it("goes to the same screen in the language that was chosen", async () => {
    await saveProfileAction({}, form(valid));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/settings?saved=1", locale: "en" });
  });

  it("stores an empty name as null", async () => {
    await saveProfileAction({}, form({ ...valid, displayName: "   " }));
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ display_name: null }));
  });

  it("reports a failure when row level security hides the row, no row comes back", async () => {
    mocks.select.mockResolvedValue({ data: [], error: null });
    expect(await saveProfileAction({}, form(valid))).toEqual({ error: "save_failed" });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("tells a rejected request from an outage", async () => {
    mocks.select.mockResolvedValue({ data: null, error: { code: "42501" } });
    expect(await saveProfileAction({}, form(valid))).toEqual({ error: "save_failed" });
    mocks.select.mockResolvedValue({ data: null, error: { code: "57P01" } });
    expect(await saveProfileAction({}, form(valid))).toEqual({ error: "unavailable" });
    mocks.select.mockResolvedValue({ data: null, error: { message: "fetch failed" } });
    expect(await saveProfileAction({}, form(valid))).toEqual({ error: "unavailable" });
  });
});
