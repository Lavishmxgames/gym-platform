import { PRIVACY_NOTICE_VERSION } from "@gym/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), redirect: vi.fn(), revalidatePath: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc }) }));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { recordConsentAction } from "./consent";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
  mocks.rpc.mockResolvedValue({ data: true, error: null });
});

describe("recording the consent from the consent screen", () => {
  it("calls the RPC with the version of the code and nothing else, then opens the app", async () => {
    await recordConsentAction({}, form({ privacy_consent: "on" }));
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("record_privacy_consent", { p_version: PRIVACY_NOTICE_VERSION });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app", locale: "es" });
  });

  it("refuses without the checkbox and calls nothing", async () => {
    for (const data of [form({}), form({ privacy_consent: "" }), form({ privacy_consent: "true" }), form({ privacy_consent: "off" })]) {
      expect(await recordConsentAction({}, data)).toEqual({ error: "consent_required" });
    }
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("never takes the version, the date or the person from the form", async () => {
    await recordConsentAction({}, form({ privacy_consent: "on", privacy_notice_version: "1999-01-01", privacy_consent_at: "1999-01-01", id: "someone-else", p_version: "1999-01-01" }));
    expect(mocks.rpc).toHaveBeenCalledWith("record_privacy_consent", { p_version: PRIVACY_NOTICE_VERSION });
  });

  it("sends a request without a session to log in and calls nothing", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    await recordConsentAction({}, form({ privacy_consent: "on" }));
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
  });

  it("sends the person to log in when the database says not signed in (42501)", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "not signed in" } });
    await recordConsentAction({}, form({ privacy_consent: "on" }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
  });

  it("lands in the app for a second click: the RPC answers false and that is fine", async () => {
    mocks.rpc.mockResolvedValue({ data: false, error: null });
    await recordConsentAction({}, form({ privacy_consent: "on" }));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app", locale: "es" });
  });

  it("says it could not save, and does not open the app, when the database refuses", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "invalid_version" } });
    expect(await recordConsentAction({}, form({ privacy_consent: "on" }))).toEqual({ error: "save_failed" });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("says the service is unavailable when there is no answer, an error without a code or a throw", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "fetch failed" } });
    expect(await recordConsentAction({}, form({ privacy_consent: "on" }))).toEqual({ error: "unavailable" });
    mocks.rpc.mockRejectedValue(new Error("network"));
    expect(await recordConsentAction({}, form({ privacy_consent: "on" }))).toEqual({ error: "unavailable" });
    mocks.getUser.mockRejectedValue(new Error("network"));
    expect(await recordConsentAction({}, form({ privacy_consent: "on" }))).toEqual({ error: "unavailable" });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("puts nothing in the address and writes no metadata", async () => {
    await recordConsentAction({}, form({ privacy_consent: "on" }));
    for (const [arg] of mocks.redirect.mock.calls) expect(JSON.stringify(arg)).not.toMatch(/\?|consent|version/);
  });
});
