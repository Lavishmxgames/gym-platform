import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  getClaims: vi.fn(),
  updateUser: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  rpc: vi.fn(),
  profile: vi.fn(),
  redirect: vi.fn(),
  request: { headers: new Headers() },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: mocks.getUser,
      getClaims: mocks.getClaims,
      updateUser: mocks.updateUser,
      signInWithPassword: mocks.signInWithPassword,
      signOut: mocks.signOut,
    },
    rpc: mocks.rpc,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.profile }) }) }),
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));
vi.mock("next/headers", () => ({ headers: async () => mocks.request.headers }));
// The waiting floor has its own tests with fake timers, here the answers are what counts
vi.mock("@/lib/min-latency", () => ({ MIN_RESPONSE_MS: 0, atLeast: <T>(_ms: number, work: () => Promise<T>) => work() }));

import { changeEmailAction, eraseAccountAction, updatePasswordAction } from "./account";

const { getUser, getClaims, updateUser, signInWithPassword, signOut, rpc, redirect } = mocks;

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const proof = "the-current-password";
const password = { password: "a-new-long-password", confirm: "a-new-long-password" };
const withCurrent = { ...password, currentPassword: proof };

const allowed = { data: [{ allowed: true, retry_after_seconds: 0 }], error: null };
const claimsOf = (amr: unknown, sub = "user-1") => ({ data: { claims: { sub, amr } }, error: null });
const nowSeconds = () => Math.floor(Date.now() / 1000);
const recovery = (age = 30) => claimsOf([{ method: "recovery", timestamp: nowSeconds() - age }]);

beforeEach(() => {
  for (const mock of [getUser, getClaims, updateUser, signInWithPassword, signOut, rpc, redirect, mocks.profile]) mock.mockReset();
  mocks.profile.mockResolvedValue({ data: { display_name: "Lucía Méndez" }, error: null });
  getUser.mockResolvedValue({ data: { user: { id: "user-1", email: "alice@example.com" } }, error: null });
  getClaims.mockResolvedValue(claimsOf([{ method: "password", timestamp: nowSeconds() - 600 }]));
  updateUser.mockResolvedValue({ error: null });
  signOut.mockResolvedValue({ error: null });
  signInWithPassword.mockResolvedValue({ error: null });
  rpc.mockImplementation(async (name: string) => (name === "begin_password_attempt" ? allowed : { data: null, error: null }));
  mocks.request.headers = new Headers({ origin: "https://app.example", host: "app.example" });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("update password in a normal session", () => {
  it("rejects a short password, a mismatch and an empty form before calling Supabase", async () => {
    for (const values of [
      { password: "a-new-long-password", confirm: "a-new-long-passwore", currentPassword: proof },
      {},
    ]) {
      expect(await updatePasswordAction({}, form(values))).toEqual({ error: "invalid_input" });
    }
    // A weak password says why, and never reaches Supabase
    for (const [password, passwordIssue] of [["short", "too_short"], ["password123456789", "common"], ["abababababababab", "repetitive"], ["x".repeat(80), "too_long"]] as const) {
      expect(await updatePasswordAction({}, form({ password, confirm: password, currentPassword: proof }))).toEqual({ error: "weak_password", passwordIssue });
    }
    expect(getUser).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("sends a person who is not signed in to the login without changing anything", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "no session" } });
    await updatePasswordAction({}, form(withCurrent));
    expect(redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(updateUser).not.toHaveBeenCalled();
    expect(getClaims).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("asks for the current password and changes nothing without it, empty or too long", async () => {
    for (const values of [password, { ...password, currentPassword: "" }, { ...password, currentPassword: "x".repeat(73) }]) {
      expect(await updatePasswordAction({}, form(values))).toEqual({ error: "invalid_input" });
    }
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("changes nothing with a wrong current password", async () => {
    signInWithPassword.mockResolvedValue({ error: { status: 400, code: "invalid_credentials", message: "Invalid login credentials" } });
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ error: "wrong_password" });
    expect(signInWithPassword).toHaveBeenCalledWith({ email: "alice@example.com", password: proof });
    expect(updateUser).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("counts the attempt, proves the password, then changes it, in that order, and never clears the count", async () => {
    const order: string[] = [];
    rpc.mockImplementation(async (name: string) => {
      order.push(name);
      return name === "begin_password_attempt" ? allowed : { data: null, error: null };
    });
    signInWithPassword.mockImplementation(async () => (order.push("proof"), { error: null }));
    updateUser.mockImplementation(async () => (order.push("update"), { error: null }));
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ saved: true });
    expect(order).toEqual(["begin_password_attempt", "proof", "update"]);
    // A right password does not give the attempt back, the only call to the database is the count
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("begin_password_attempt", { p_action: "current_password" });
    expect(updateUser).toHaveBeenCalledWith({ password: "a-new-long-password" });
    expect(signOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it("does not try the password at all once the counter says no, and tells for how long in minutes", async () => {
    for (const [seconds, minutes] of [[1, 1], [60, 1], [61, 2], [1500, 25], [1800, 30]] as const) {
      rpc.mockResolvedValue({ data: [{ allowed: false, retry_after_seconds: seconds }], error: null });
      expect(await updatePasswordAction({}, form(withCurrent)), `${seconds}s`).toEqual({ error: "locked", retryMinutes: minutes });
    }
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("closes the door when the counter fails, answers badly or is missing", async () => {
    const broken: unknown[] = [
      { data: null, error: { message: "function does not exist", code: "PGRST202" } },
      { data: null, error: null },
      { data: [], error: null },
      { data: [{ allowed: "yes", retry_after_seconds: 0 }], error: null },
      { data: [{ allowed: true }], error: null },
      { data: [{ allowed: true, retry_after_seconds: -5 }], error: null },
      { data: [{ allowed: true, retry_after_seconds: 0 }, { allowed: true, retry_after_seconds: 0 }], error: null },
      { data: { allowed: true, retry_after_seconds: 0 }, error: null },
    ];
    for (const answer of broken) {
      rpc.mockResolvedValue(answer);
      expect(await updatePasswordAction({}, form(withCurrent)), JSON.stringify(answer)).toEqual({ error: "unavailable" });
    }
    rpc.mockRejectedValue(new Error("network"));
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ error: "unavailable" });
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("stops guessing after five wrong attempts, a counter like the one in the database", async () => {
    let used = 0;
    rpc.mockImplementation(async (name: string) => {
      if (name !== "begin_password_attempt") return { data: null, error: null };
      used += 1;
      return { data: [{ allowed: used <= 5, retry_after_seconds: used <= 5 ? 0 : 1800 }], error: null };
    });
    signInWithPassword.mockResolvedValue({ error: { status: 400, code: "invalid_credentials", message: "x" } });
    const answers = [];
    for (let i = 0; i < 8; i++) answers.push(await updatePasswordAction({}, form(withCurrent)));
    expect(answers.map((answer) => answer.error)).toEqual([...Array(5).fill("wrong_password"), ...Array(3).fill("locked")]);
    expect(signInWithPassword).toHaveBeenCalledTimes(5);
  });

  it("reports an outage or a limit of Supabase while checking the password", async () => {
    signInWithPassword.mockResolvedValueOnce({ error: { status: 429, message: "slow" } });
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ error: "rate_limited" });
    signInWithPassword.mockResolvedValueOnce({ error: { status: 0, message: "fetch failed" } });
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ error: "unavailable" });
    signInWithPassword.mockRejectedValueOnce(new Error("boom"));
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ error: "unavailable" });
    signInWithPassword.mockResolvedValueOnce({ error: { status: 400, code: "email_not_confirmed", message: "confirm" } });
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ error: "save_failed" });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("tells the person when the other sessions could not be closed, with a returned error or a rejection", async () => {
    signOut.mockResolvedValue({ error: { message: "could not sign out" } });
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ saved: true, othersOpen: true });
    signOut.mockRejectedValue(new Error("network"));
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ saved: true, othersOpen: true });
  });

  it("keeps the email and the display name out of the new password, before the current one is tried", async () => {
    for (const weak of ["alice is my favorite name", "my passphrase for lucía here"]) {
      expect(await updatePasswordAction({}, form({ password: weak, confirm: weak, currentPassword: proof }))).toEqual({ error: "weak_password", passwordIssue: "context" });
    }
    expect(rpc).not.toHaveBeenCalled();
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("still applies the policy when the profile cannot be read, and in a recovery session", async () => {
    mocks.profile.mockRejectedValue(new Error("network"));
    expect(await updatePasswordAction({}, form({ password: "abababababababab", confirm: "abababababababab", currentPassword: proof }))).toEqual({ error: "weak_password", passwordIssue: "repetitive" });
    getClaims.mockResolvedValue(recovery());
    expect(await updatePasswordAction({}, form({ password: "alice and her long phrase", confirm: "alice and her long phrase" }))).toEqual({ error: "weak_password", passwordIssue: "context" });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("does not close any session when the change failed", async () => {
    updateUser.mockResolvedValue({ error: { status: 422, code: "same_password", message: "same" } });
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ error: "same_password" });
    expect(signOut).not.toHaveBeenCalled();
  });

  it("tells weak, rate limited, unavailable and other failures apart", async () => {
    updateUser.mockResolvedValueOnce({ error: { status: 422, code: "weak_password", message: "weak" } });
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ error: "weak_password" });
    updateUser.mockResolvedValueOnce({ error: { status: 429, message: "slow down" } });
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ error: "rate_limited" });
    updateUser.mockResolvedValueOnce({ error: { status: 500, message: "boom" } });
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ error: "unavailable" });
    updateUser.mockResolvedValueOnce({ error: { status: 0, message: "fetch failed" } });
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ error: "unavailable" });
    updateUser.mockResolvedValueOnce({ error: { status: 400, code: "other", message: "?" } });
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ error: "save_failed" });
  });
});

describe("update password in a recovery session", () => {
  it("does not ask for the current password, it does not count or check anything", async () => {
    getClaims.mockResolvedValue(recovery());
    expect(await updatePasswordAction({}, form(password))).toEqual({ saved: true });
    expect(rpc).not.toHaveBeenCalled();
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(updateUser).toHaveBeenCalledWith({ password: "a-new-long-password" });
    expect(signOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it("confirms the person with getUser before it reads the claims, and with the same user", async () => {
    const order: string[] = [];
    getUser.mockImplementation(async () => (order.push("getUser"), { data: { user: { id: "user-1", email: "alice@example.com" } }, error: null }));
    getClaims.mockImplementation(async () => (order.push("getClaims"), recovery()));
    await updatePasswordAction({}, form(password));
    expect(order).toEqual(["getUser", "getClaims"]);
  });

  it("does not believe the browser: a form field or a flag cannot make a normal session a recovery one", async () => {
    for (const extra of [{ reset: "1" }, { recovery: "1" }, { amr: "recovery" }, { type: "recovery" }]) {
      expect(await updatePasswordAction({}, form({ ...password, ...extra })), JSON.stringify(extra)).toEqual({ error: "invalid_input" });
    }
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("treats the session as a normal one when the claims are doubtful", async () => {
    const doubtful: unknown[] = [
      claimsOf([{ method: "recovery", timestamp: nowSeconds() - 30 }], "someone-else"),
      claimsOf([{ method: "recovery", timestamp: nowSeconds() - 7200 }]),
      claimsOf([{ method: "recovery", timestamp: nowSeconds() + 7200 }]),
      claimsOf([{ method: "recovery" }]),
      claimsOf(["recovery"]),
      claimsOf("recovery"),
      claimsOf(undefined),
      claimsOf([{ method: "otp", timestamp: nowSeconds() }]),
      claimsOf([{ method: "magiclink", timestamp: nowSeconds() }]),
      { data: null, error: null },
      { data: { claims: { amr: [{ method: "recovery", timestamp: nowSeconds() }] } }, error: null },
      { data: recovery().data, error: { message: "bad jwt" } },
    ];
    for (const claims of doubtful) {
      getClaims.mockResolvedValue(claims);
      expect(await updatePasswordAction({}, form(password)), JSON.stringify(claims)).toEqual({ error: "invalid_input" });
    }
    getClaims.mockRejectedValue(new Error("network"));
    expect(await updatePasswordAction({}, form(password))).toEqual({ error: "invalid_input" });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("asks for the current password of a recovery session that is too old", async () => {
    getClaims.mockResolvedValue(recovery(7200));
    expect(await updatePasswordAction({}, form(withCurrent))).toEqual({ saved: true });
    expect(signInWithPassword).toHaveBeenCalledTimes(1);
  });
});

describe("Secure password change turned on in Supabase", () => {
  it("tells the person to sign in again when Supabase asks for a reauthentication, on a password change", async () => {
    for (const code of ["reauthentication_needed", "reauthentication_not_valid", "reauth_nonce_missing"]) {
      updateUser.mockResolvedValueOnce({ error: { status: 400, code, message: "Password update requires reauthentication" } });
      expect(await updatePasswordAction({}, form(withCurrent)), code).toEqual({ error: "reauthentication_needed" });
    }
    expect(signOut).not.toHaveBeenCalled();
  });

  it("answers the same in a recovery session", async () => {
    getClaims.mockResolvedValue(recovery());
    updateUser.mockResolvedValueOnce({ error: { status: 400, code: "reauthentication_needed", message: "needs reauth" } });
    expect(await updatePasswordAction({}, form(password))).toEqual({ error: "reauthentication_needed" });
  });

  it("does not take the answer for a sent link when it comes while changing the email", async () => {
    updateUser.mockResolvedValueOnce({ error: { status: 400, code: "reauthentication_needed", message: "needs reauth" } });
    expect(await changeEmailAction({}, form({ email: "new@example.com", currentPassword: proof }))).toEqual({ error: "reauthentication_needed" });
  });

  it("gives the code priority over the status, and never reports the change as saved", async () => {
    updateUser.mockResolvedValueOnce({ error: { status: 422, code: "reauthentication_not_valid", message: "x" } });
    const answer = await updatePasswordAction({}, form(withCurrent));
    expect(answer).toEqual({ error: "reauthentication_needed" });
    expect(answer.saved).toBeUndefined();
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
    expect(rpc).not.toHaveBeenCalled();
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

  it("asks for the current password even in a recovery session, the email decides who recovers the account", async () => {
    getClaims.mockResolvedValue(recovery());
    expect(await changeEmailAction({}, form({ email: "new@example.com" }))).toEqual({ error: "invalid_input" });
    expect(await changeEmailAction({}, form({ email: "new@example.com", currentPassword: proof }))).toEqual({ notice: "email_change_sent" });
    expect(signInWithPassword).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("begin_password_attempt", { p_action: "current_password" });
  });

  it("counts the attempt before the password is tried, and stops when the counter says no", async () => {
    rpc.mockResolvedValue({ data: [{ allowed: false, retry_after_seconds: 1700 }], error: null });
    expect(await changeEmailAction({}, form({ email: "new@example.com", currentPassword: proof }))).toEqual({ error: "locked", retryMinutes: 29 });
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("does not count anything when the input is invalid or the origin cannot be trusted", async () => {
    await changeEmailAction({}, form({ email: "nope", currentPassword: proof }));
    mocks.request.headers = new Headers({ origin: "https://evil.example", host: "app.example" });
    await changeEmailAction({}, form({ email: "new@example.com", currentPassword: proof }));
    expect(rpc).not.toHaveBeenCalled();
  });

  it("closes the door when the counter fails", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await changeEmailAction({}, form({ email: "new@example.com", currentPassword: proof }))).toEqual({ error: "unavailable" });
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("stops guessing the password after five wrong attempts", async () => {
    let used = 0;
    rpc.mockImplementation(async (name: string) => {
      if (name !== "begin_password_attempt") return { data: null, error: null };
      used += 1;
      return { data: [{ allowed: used <= 5, retry_after_seconds: used <= 5 ? 0 : 1800 }], error: null };
    });
    signInWithPassword.mockResolvedValue({ error: { status: 400, code: "invalid_credentials", message: "x" } });
    const answers = [];
    for (let i = 0; i < 7; i++) answers.push((await changeEmailAction({}, form({ email: "new@example.com", currentPassword: `guess-${i}` }))).error);
    expect(answers).toEqual([...Array(5).fill("wrong_password"), "locked", "locked"]);
    expect(signInWithPassword).toHaveBeenCalledTimes(5);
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

describe("what is never written to the logs", () => {
  it("keeps passwords and emails out of the console in every path", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
    signInWithPassword.mockResolvedValueOnce({ error: { status: 400, code: "invalid_credentials", message: "x" } });
    await updatePasswordAction({}, form(withCurrent));
    rpc.mockResolvedValueOnce({ data: [{ allowed: false, retry_after_seconds: 100 }], error: null });
    await changeEmailAction({}, form({ email: "new@example.com", currentPassword: proof }));
    updateUser.mockResolvedValueOnce({ error: { status: 400, code: "reauthentication_needed", message: "x" } });
    await updatePasswordAction({}, form(withCurrent));
    const written = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    for (const secret of [proof, "a-new-long-password", "alice@example.com", "new@example.com"]) expect(written).not.toContain(secret);
  });
});

describe("erase the account", () => {
  const phrase = "ELIMINAR MI CUENTA";
  const values = { currentPassword: proof, confirmation: phrase };
  const erased = { data: null, error: null };

  const database = (answer: object | (() => never)) =>
    rpc.mockImplementation(async (name: string) => {
      if (name === "begin_password_attempt") return allowed;
      if (typeof answer === "function") return answer();
      return answer;
    });

  beforeEach(() => {
    database(erased);
  });

  it("rejects an empty form, a missing password and a missing phrase before calling Supabase", async () => {
    for (const input of [{}, { currentPassword: proof }, { confirmation: phrase }, { currentPassword: "", confirmation: phrase }, { currentPassword: "x".repeat(73), confirmation: phrase }, { currentPassword: proof, confirmation: "x".repeat(101) }]) {
      expect(await eraseAccountAction({}, form(input))).toEqual({ error: "invalid_input" });
    }
    expect(getUser).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("asks for the phrase of the language of the screen and spends nothing when it does not match", async () => {
    for (const confirmation of ["DELETE MY ACCOUNT", "ELIMINAR", "eliminar mi cuenta ya", "ELIMINAR-MI-CUENTA", " "]) {
      expect(await eraseAccountAction({}, form({ ...values, confirmation })), confirmation).toEqual({ error: "wrong_confirmation" });
    }
    // The typed phrase is checked first: a typo does not use up an attempt at the password
    expect(getUser).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it("accepts the phrase in any letter case and with extra spaces", async () => {
    await eraseAccountAction({}, form({ ...values, confirmation: "  Eliminar   mi CUENTA " }));
    expect(rpc).toHaveBeenCalledWith("erase_my_account");
  });

  it("sends a person who is not signed in to the login without erasing anything", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "no session" } });
    await eraseAccountAction({}, form(values));
    expect(redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(rpc).not.toHaveBeenCalled();
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it("erases nothing with a wrong password, and the person stays signed in", async () => {
    signInWithPassword.mockResolvedValue({ error: { status: 400, code: "invalid_credentials", message: "Invalid login credentials" } });
    expect(await eraseAccountAction({}, form(values))).toEqual({ error: "wrong_password" });
    expect(rpc).not.toHaveBeenCalledWith("erase_my_account");
    expect(signOut).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("is locked after too many tries at the password, and never reaches the erasure", async () => {
    rpc.mockResolvedValue({ data: [{ allowed: false, retry_after_seconds: 1200 }], error: null });
    expect(await eraseAccountAction({}, form(values))).toEqual({ error: "locked", retryMinutes: 20 });
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalledWith("erase_my_account");
  });

  it("counts the attempt, proves the password, erases, signs out and redirects, in that order", async () => {
    const order: string[] = [];
    rpc.mockImplementation(async (name: string) => {
      order.push(name);
      return name === "begin_password_attempt" ? allowed : erased;
    });
    signInWithPassword.mockImplementation(async () => (order.push("proof"), { error: null }));
    signOut.mockImplementation(async () => (order.push("signOut"), { error: null }));
    redirect.mockImplementation(() => void order.push("redirect"));
    await eraseAccountAction({}, form(values));
    expect(order).toEqual(["begin_password_attempt", "proof", "erase_my_account", "signOut", "redirect"]);
    expect(redirect).toHaveBeenCalledWith({ href: "/account-deleted", locale: "es" });
  });

  it("sends no id to the database: it only ever erases the caller, whatever the form says", async () => {
    await eraseAccountAction({}, form({ ...values, userId: "user-2", id: "user-2", user_id: "user-2" }));
    const erasures = rpc.mock.calls.filter(([name]) => name === "erase_my_account");
    expect(erasures).toEqual([["erase_my_account"]]);
  });

  it("tells the last admin to name somebody else and does not sign out or redirect", async () => {
    database({ data: null, error: { code: "55000", message: "cannot erase the last admin" } });
    expect(await eraseAccountAction({}, form(values))).toEqual({ error: "last_admin" });
    expect(signOut).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("does not confuse another 55000 with the last admin", async () => {
    database({ data: null, error: { code: "55000", message: "something else is not ready" } });
    expect(await eraseAccountAction({}, form(values))).toEqual({ error: "save_failed" });
  });

  it("reports a missing recent sign in, a failure and an outage, and keeps the person signed in", async () => {
    database({ data: null, error: { code: "28000", message: "recent sign in required" } });
    expect(await eraseAccountAction({}, form(values))).toEqual({ error: "recent_sign_in" });
    database({ data: null, error: { code: "XX000", message: "boom" } });
    expect(await eraseAccountAction({}, form(values))).toEqual({ error: "save_failed" });
    // No code: the answer never arrived, the erasure may have committed. The person is told that, not "nothing happened"
    database({ data: null, error: { message: "fetch failed" } });
    expect(await eraseAccountAction({}, form(values))).toEqual({ error: "unconfirmed" });
    database(() => {
      throw new Error("network down");
    });
    expect(await eraseAccountAction({}, form(values))).toEqual({ error: "unconfirmed" });
    expect(signOut).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("takes a second click as done: the account is already gone", async () => {
    database({ data: null, error: { code: "P0002", message: "account not found" } });
    expect(await eraseAccountAction({}, form(values))).toEqual({});
    expect(redirect).toHaveBeenCalledWith({ href: "/account-deleted", locale: "es" });
  });

  it("still lands on the done page when closing the session fails, the tokens are dead already", async () => {
    signOut.mockRejectedValue(new Error("user not found"));
    await eraseAccountAction({}, form(values));
    expect(redirect).toHaveBeenCalledWith({ href: "/account-deleted", locale: "es" });
  });

  it("writes neither the password nor the email to the logs", async () => {
    const spies = [vi.spyOn(console, "log"), vi.spyOn(console, "info"), vi.spyOn(console, "warn"), vi.spyOn(console, "error")].map((spy) => spy.mockImplementation(() => undefined));
    database({ data: null, error: { code: "XX000", message: "boom" } });
    await eraseAccountAction({}, form(values));
    const written = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    for (const secret of [proof, "alice@example.com"]) expect(written).not.toContain(secret);
  });
});
