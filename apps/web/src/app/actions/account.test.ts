import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  updateUser: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  redirect: vi.fn(),
  request: { headers: new Headers() },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: mocks.getUser,
      updateUser: mocks.updateUser,
      signInWithPassword: mocks.signInWithPassword,
      signOut: mocks.signOut,
    },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));
vi.mock("next/headers", () => ({ headers: async () => mocks.request.headers }));

import { changeEmailAction, updatePasswordAction } from "./account";

const { getUser, updateUser, signInWithPassword, signOut, redirect } = mocks;

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const password = { password: "a-new-long-password", confirm: "a-new-long-password" };
const proof = "the-current-password";

beforeEach(() => {
  for (const mock of [getUser, updateUser, signInWithPassword, signOut, redirect]) mock.mockReset();
  getUser.mockResolvedValue({ data: { user: { id: "user-1", email: "alice@example.com" } }, error: null });
  updateUser.mockResolvedValue({ error: null });
  signOut.mockResolvedValue({ error: null });
  signInWithPassword.mockResolvedValue({ error: null });
  mocks.request.headers = new Headers({ origin: "https://app.example", host: "app.example" });
});

describe("update password", () => {
  it("rejects a short password, a mismatch and an empty form before calling Supabase", async () => {
    for (const values of [
      { password: "short", confirm: "short" },
      { password: "a-new-long-password", confirm: "a-new-long-passwore" },
      {},
    ]) {
      expect(await updatePasswordAction({}, form(values))).toEqual({ error: "invalid_input" });
    }
    expect(getUser).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("sends a person who is not signed in to the login without changing anything", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "no session" } });
    await updatePasswordAction({}, form(password));
    expect(redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("confirms the person with getUser, changes the password and closes the other sessions", async () => {
    expect(await updatePasswordAction({}, form(password))).toEqual({ saved: true });
    expect(getUser).toHaveBeenCalledTimes(1);
    expect(updateUser).toHaveBeenCalledWith({ password: "a-new-long-password" });
    expect(signOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it("tells the person when the other sessions could not be closed, with a returned error or a rejection", async () => {
    signOut.mockResolvedValue({ error: { message: "could not sign out" } });
    expect(await updatePasswordAction({}, form(password))).toEqual({ saved: true, othersOpen: true });
    signOut.mockRejectedValue(new Error("network"));
    expect(await updatePasswordAction({}, form(password))).toEqual({ saved: true, othersOpen: true });
  });

  it("does not close any session when the change failed", async () => {
    updateUser.mockResolvedValue({ error: { status: 422, code: "same_password", message: "same" } });
    expect(await updatePasswordAction({}, form(password))).toEqual({ error: "same_password" });
    expect(signOut).not.toHaveBeenCalled();
  });

  it("tells weak, rate limited, unavailable and other failures apart", async () => {
    updateUser.mockResolvedValueOnce({ error: { status: 422, code: "weak_password", message: "weak" } });
    expect(await updatePasswordAction({}, form(password))).toEqual({ error: "weak_password" });
    updateUser.mockResolvedValueOnce({ error: { status: 429, message: "slow down" } });
    expect(await updatePasswordAction({}, form(password))).toEqual({ error: "rate_limited" });
    updateUser.mockResolvedValueOnce({ error: { status: 500, message: "boom" } });
    expect(await updatePasswordAction({}, form(password))).toEqual({ error: "unavailable" });
    updateUser.mockResolvedValueOnce({ error: { status: 0, message: "fetch failed" } });
    expect(await updatePasswordAction({}, form(password))).toEqual({ error: "unavailable" });
    updateUser.mockResolvedValueOnce({ error: { status: 400, code: "other", message: "?" } });
    expect(await updatePasswordAction({}, form(password))).toEqual({ error: "save_failed" });
  });
});

describe("change email", () => {
  it("rejects an invalid email, and the same email the person already has", async () => {
    expect(await changeEmailAction({}, form({ email: "nope", currentPassword: proof }))).toEqual({ error: "invalid_input" });
    expect(await changeEmailAction({}, form({ email: " ALICE@example.com ", currentPassword: proof }))).toEqual({ error: "invalid_input" });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("sends a person who is not signed in to the login", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "no session" } });
    await changeEmailAction({}, form({ email: "new@example.com", currentPassword: proof }));
    expect(redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("asks for the change with a link that comes back through the callback on this site", async () => {
    expect(await changeEmailAction({}, form({ email: "New@Example.com", currentPassword: proof }))).toEqual({ notice: "email_change_sent" });
    expect(updateUser).toHaveBeenCalledWith(
      { email: "new@example.com" },
      { emailRedirectTo: `https://app.example/auth/callback?next=${encodeURIComponent("/es/app/account")}` },
    );
  });

  it("asks for the current password and changes nothing without it or with a wrong one", async () => {
    expect(await changeEmailAction({}, form({ email: "new@example.com" }))).toEqual({ error: "invalid_input" });
    signInWithPassword.mockResolvedValue({ error: { status: 400, code: "invalid_credentials", message: "Invalid login credentials" } });
    expect(await changeEmailAction({}, form({ email: "new@example.com", currentPassword: proof }))).toEqual({ error: "wrong_password" });
    expect(signInWithPassword).toHaveBeenCalledWith({ email: "alice@example.com", password: proof });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("reports an outage or a limit while checking the password, not a wrong password", async () => {
    signInWithPassword.mockResolvedValueOnce({ error: { status: 429, message: "slow" } });
    expect(await changeEmailAction({}, form({ email: "new@example.com", currentPassword: proof }))).toEqual({ error: "rate_limited" });
    signInWithPassword.mockResolvedValueOnce({ error: { status: 0, message: "fetch failed" } });
    expect(await changeEmailAction({}, form({ email: "new@example.com", currentPassword: proof }))).toEqual({ error: "unavailable" });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("checks the password before asking for the change, and closes the other sessions after the proof", async () => {
    const order: string[] = [];
    signInWithPassword.mockImplementation(async () => {
      order.push("proof");
      return { error: null };
    });
    updateUser.mockImplementation(async () => {
      order.push("update");
      return { error: null };
    });
    signOut.mockImplementation(async () => {
      order.push("others");
      return { error: null };
    });
    await changeEmailAction({}, form({ email: "new@example.com", currentPassword: proof }));
    expect(order).toEqual(["proof", "others", "update"]);
    expect(signOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it("does not even check the password when the origin cannot be trusted", async () => {
    mocks.request.headers = new Headers({ origin: "https://evil.example", host: "app.example" });
    await changeEmailAction({}, form({ email: "new@example.com", currentPassword: proof }));
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("accepts a short current password, an older account may have one, but not an empty or huge one", async () => {
    await expect(changeEmailAction({}, form({ email: "new@example.com", currentPassword: "short" }))).resolves.toEqual({ notice: "email_change_sent" });
    expect(await changeEmailAction({}, form({ email: "new@example.com", currentPassword: "" }))).toEqual({ error: "invalid_input" });
    expect(await changeEmailAction({}, form({ email: "new@example.com", currentPassword: "x".repeat(73) }))).toEqual({ error: "invalid_input" });
  });

  it("does not call a rejected sign in with another cause a wrong password", async () => {
    signInWithPassword.mockResolvedValueOnce({ error: { status: 400, code: "email_not_confirmed", message: "confirm" } });
    expect(await changeEmailAction({}, form({ email: "new@example.com", currentPassword: proof }))).toEqual({ error: "save_failed" });
  });

  it("gives the limit of emails the same answer as a sent link, it only applies to real addresses", async () => {
    updateUser.mockResolvedValue({ error: { status: 429, code: "over_email_send_rate_limit", message: "email rate limit" } });
    expect(await changeEmailAction({}, form({ email: "a@example.com", currentPassword: proof }))).toEqual({ notice: "email_change_sent" });
    updateUser.mockResolvedValue({ error: { status: 429, code: "over_request_rate_limit", message: "too many" } });
    expect(await changeEmailAction({}, form({ email: "a@example.com", currentPassword: proof }))).toEqual({ error: "rate_limited" });
  });

  it("answers the same for an address that already has an account", async () => {
    updateUser.mockResolvedValue({ error: { status: 422, code: "email_exists", message: "exists" } });
    expect(await changeEmailAction({}, form({ email: "taken@example.com", currentPassword: proof }))).toEqual({ notice: "email_change_sent" });
  });

  it("tells rate limited, unavailable and rejected changes apart", async () => {
    updateUser.mockResolvedValueOnce({ error: { status: 429, message: "slow" } });
    expect(await changeEmailAction({}, form({ email: "a@example.com", currentPassword: proof }))).toEqual({ error: "rate_limited" });
    updateUser.mockResolvedValueOnce({ error: { message: "network" } });
    expect(await changeEmailAction({}, form({ email: "a@example.com", currentPassword: proof }))).toEqual({ error: "unavailable" });
    updateUser.mockResolvedValueOnce({ error: { status: 0, message: "fetch failed" } });
    expect(await changeEmailAction({}, form({ email: "a@example.com", currentPassword: proof }))).toEqual({ error: "unavailable" });
    updateUser.mockResolvedValueOnce({ error: { status: 400, code: "other", message: "?" } });
    expect(await changeEmailAction({}, form({ email: "a@example.com", currentPassword: proof }))).toEqual({ error: "save_failed" });
  });

  it("sends nothing when the origin cannot be trusted", async () => {
    mocks.request.headers = new Headers({ origin: "https://evil.example", host: "app.example" });
    expect(await changeEmailAction({}, form({ email: "new@example.com", currentPassword: proof }))).toEqual({ error: "unavailable" });
    expect(updateUser).not.toHaveBeenCalled();
  });
});
