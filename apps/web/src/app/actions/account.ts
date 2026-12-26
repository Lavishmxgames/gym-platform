"use server";

import { CAPTCHA_FIELD, checkPassword, confirmsErasure, currentPasswordSchema, emailChangeSchema, eraseRequestSchema, newPasswordSchema, passwordIssueOf, type PasswordIssue } from "@gym/shared";
import { getLocale } from "next-intl/server";
import { headers } from "next/headers";
import { redirect } from "@/i18n/navigation";
import { readCaptcha } from "@/lib/captcha";
import { verifyCurrentPassword, type ProofResult } from "@/lib/current-password";
import { atLeast, MIN_RESPONSE_MS } from "@/lib/min-latency";
import { trustedOrigin } from "@/lib/origin";
import { isRecoverySession } from "@/lib/recovery";
import { createClient } from "@/lib/supabase/server";

export type PasswordState = {
  error?:
    | "invalid_input"
    | "wrong_password"
    | "locked"
    | "same_password"
    | "weak_password"
    | "reauthentication_needed"
    | "captcha_required"
    | "captcha_failed"
    | "rate_limited"
    | "save_failed"
    | "unavailable";
  /** Minutes until another attempt at the current password is allowed, only with `locked` */
  retryMinutes?: number;
  /** What is wrong with the new password, only with `weak_password` */
  passwordIssue?: PasswordIssue;
  saved?: boolean;
  /** The password changed but the other sessions could not be closed, the person must know */
  othersOpen?: boolean;
};

export type EmailState = {
  error?: "invalid_input" | "wrong_password" | "locked" | "reauthentication_needed" | "captcha_required" | "captcha_failed" | "rate_limited" | "save_failed" | "unavailable";
  retryMinutes?: number;
  notice?: "email_change_sent";
};

export type EraseState = {
  error?:
    | "invalid_input"
    | "wrong_confirmation"
    | "wrong_password"
    | "locked"
    | "rate_limited"
    | "last_admin"
    | "recent_sign_in"
    | "captcha_required"
    | "captcha_failed"
    | "unavailable"
    | "unconfirmed"
    | "save_failed";
  retryMinutes?: number;
};

type AuthFailure = { status?: number | undefined; code?: string | undefined };

/** A missing status means the request never reached Supabase. */
function classify(error: AuthFailure): "rate_limited" | "unavailable" | "other" {
  if (error.status === 429) return "rate_limited";
  // A network failure comes with status 0 or with none, both mean the request did not get an answer
  if (!error.status || error.status >= 500) return "unavailable";
  return "other";
}

/**
 * With Secure password change on, Supabase asks for a recent sign in or a code sent by email before it accepts a new
 * password. The app proves the current password right before the change, which is a recent sign in, so this is not
 * expected today. If it ever shows up the person is told to sign in again, no code screen exists yet.
 */
const REAUTHENTICATION_CODES = new Set(["reauthentication_needed", "reauthentication_not_valid", "reauth_nonce_missing"]);

/** The own display name, only to keep it out of the new password. A failed read is no name, the policy still applies. */
async function readDisplayName(supabase: Awaited<ReturnType<typeof createClient>>, userId: string): Promise<string | null> {
  try {
    const { data } = await supabase.from("profiles").select("display_name").eq("id", userId).maybeSingle();
    return typeof data?.display_name === "string" ? data.display_name : null;
  } catch {
    return null;
  }
}

async function signedInUser() {
  const supabase = await createClient();
  // A change of credentials is a write, so the person is confirmed with getUser(), which asks Supabase
  const { data, error } = await supabase.auth.getUser();
  return { supabase, user: error ? null : data.user };
}

/** What the person is told when the current password could not be proven, the same words in both forms */
function proofState(proof: Extract<ProofResult, { ok: false }>): {
  error: "locked" | "wrong_password" | "rate_limited" | "unavailable" | "save_failed" | "captcha_failed";
  retryMinutes?: number;
} {
  return proof.reason === "locked" ? { error: "locked", retryMinutes: proof.retryMinutes } : { error: proof.reason };
}

/**
 * Sets a new password for the signed in person. It is used after the link of a reset, which opens a session, and
 * from the account page. A normal session has to give the current password, so a stolen session alone cannot change
 * it. A session opened by the link of a reset does not know it, so it is exempt. Which one it is comes from the
 * authentication methods of the verified token, never from the form or the address. The other sessions are closed
 * afterwards so a stolen session does not outlive the change.
 */
export async function updatePasswordAction(_previous: PasswordState, formData: FormData): Promise<PasswordState> {
  // The policy without the person's words first, it needs no call. The words come after the person is known
  const parsed = newPasswordSchema.safeParse({ password: formData.get("password"), confirm: formData.get("confirm") });
  if (!parsed.success) {
    const passwordIssue = passwordIssueOf(parsed.error);
    return passwordIssue ? { error: "weak_password", passwordIssue } : { error: "invalid_input" };
  }

  const { supabase, user } = await signedInUser();
  if (!user) {
    redirect({ href: "/login", locale: await getLocale() });
    return {};
  }

  // The email and the display name must not be inside the password. Checked before the current password is tried,
  // so a refused new password does not use up an attempt
  const contextIssue = checkPassword(parsed.data.password, { email: user.email, displayName: await readDisplayName(supabase, user.id) });
  if (contextIssue) return { error: "weak_password", passwordIssue: contextIssue };

  if (!(await isRecoverySession(supabase, user))) {
    const current = currentPasswordSchema.safeParse(formData.get("currentPassword"));
    if (!current.success || !user.email) return { error: "invalid_input" };
    // The proof is a password sign in, which Supabase protects with the CAPTCHA when it is on. Checked before the attempt is counted
    const captcha = readCaptcha(formData.get(CAPTCHA_FIELD));
    if (!captcha.ok) return { error: "captcha_required" };
    const proof = await verifyCurrentPassword(supabase, user.email, current.data, supabase, captcha.options);
    if (!proof.ok) return proofState(proof);
  }

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code && REAUTHENTICATION_CODES.has(error.code)) return { error: "reauthentication_needed" };
    const kind = classify(error);
    if (kind !== "other") return { error: kind };
    if (error.code === "same_password") return { error: "same_password" };
    // The password setting of the Supabase panel refused it, there is no detail to show
    if (error.code === "weak_password") return { error: "weak_password" };
    return { error: "save_failed" };
  }

  // The password is already changed, a failure here must not report the change as failed, but the person is told
  // that the other sessions stay open. signOut returns its error, it does not throw
  const closed = await supabase.auth.signOut({ scope: "others" }).then(
    (result) => !result.error,
    () => false,
  );
  return closed ? { saved: true } : { saved: true, othersOpen: true };
}

/**
 * Asks to change the email. The current password is asked again, because the email decides who can recover the
 * account: a stolen session alone must not be enough to take it over. Not even a session opened by a reset link is
 * exempt here. The password is tried behind a counter in the database (migration 0019). Supabase sends a link to
 * confirm and, with secure email change on, to the old address too. The answer is the same whether or not the new
 * address already has an account, including when Supabase limits the emails, which it only does for an address that
 * exists. The time is kept the same too: the request waits for a floor, so sending the email is not noticeable.
 */
export async function changeEmailAction(_previous: EmailState, formData: FormData): Promise<EmailState> {
  const parsed = emailChangeSchema.safeParse({ email: formData.get("email") });
  const current = currentPasswordSchema.safeParse(formData.get("currentPassword"));
  if (!parsed.success || !current.success) return { error: "invalid_input" };

  const { supabase, user } = await signedInUser();
  if (!user) {
    redirect({ href: "/login", locale: await getLocale() });
    return {};
  }
  if (!user.email || user.email.toLowerCase() === parsed.data.email) return { error: "invalid_input" };

  // Checked before the password: with an origin that cannot be trusted nothing happens at all
  const locale = await getLocale();
  const origin = trustedOrigin(await headers());
  if (!origin) return { error: "unavailable" };
  const captcha = readCaptcha(formData.get(CAPTCHA_FIELD));
  if (!captcha.ok) return { error: "captcha_required" };
  const next = encodeURIComponent(`/${locale}/app/account`);

  // Proves that the person at the keyboard knows the password, not only that the session is open
  const proof = await verifyCurrentPassword(supabase, user.email, current.data, supabase, captcha.options);
  if (!proof.ok) return proofState(proof);
  // The proof opened a new session and the old one stays alive without a cookie. Closing the others also ends a
  // stolen session. A failure here does not stop the change
  await supabase.auth.signOut({ scope: "others" }).catch(() => undefined);

  const { error } = await atLeast(MIN_RESPONSE_MS, () =>
    supabase.auth.updateUser({ email: parsed.data.email }, { emailRedirectTo: `${origin}/auth/callback?next=${next}` }),
  );
  if (error) {
    if (error.code && REAUTHENTICATION_CODES.has(error.code)) return { error: "reauthentication_needed" };
    const sameAsSent = error.code === "email_exists" || error.code === "over_email_send_rate_limit";
    const kind = classify(error);
    if (kind !== "other" && !sameAsSent) return { error: kind };
    // An address that already has an account, or the limit of emails of Supabase, which only applies to an address
    // that exists, look the same as a sent link. Anything else is a rejected change
    if (!sameAsSent) return { error: "save_failed" };
  }
  return { notice: "email_change_sent" };
}

/**
 * Erases the account of the signed in person for good. Four things must be true, in this order, and the first three are
 * checked before anything is spent:
 *   1. the typed phrase of the language of the screen (it does not use up a password attempt)
 *   2. the person, confirmed with getUser()
 *   3. the current password, behind the counter of 5 per 30 minutes shared with the email and password forms. The proof is
 *      a fresh sign in, and the database requires exactly that (a password sign in in the last 60 seconds), so a stolen
 *      older token cannot call the function by itself
 *   4. the database function erase_my_account, one transaction: it refuses the last admin and deletes the auth user, which
 *      cascades to everything. There is no id to send, it only ever erases the caller
 * Then the session is closed and the person lands on a page that says it is done. A repeated call (a second click, a
 * second tab) finds no account and ends the same way. Nothing is read from the form but the two fields.
 */
export async function eraseAccountAction(_previous: EraseState, formData: FormData): Promise<EraseState> {
  const parsed = eraseRequestSchema.safeParse({ currentPassword: formData.get("currentPassword"), confirmation: formData.get("confirmation") });
  if (!parsed.success) return { error: "invalid_input" };
  const locale = await getLocale();
  if (!confirmsErasure(parsed.data.confirmation, locale)) return { error: "wrong_confirmation" };

  const { supabase, user } = await signedInUser();
  if (!user) {
    redirect({ href: "/login", locale });
    return {};
  }
  if (!user.email) return { error: "invalid_input" };
  const captcha = readCaptcha(formData.get(CAPTCHA_FIELD));
  if (!captcha.ok) return { error: "captcha_required" };

  const proof = await verifyCurrentPassword(supabase, user.email, parsed.data.currentPassword, supabase, captcha.options);
  if (!proof.ok) return proofState(proof);

  let failure: { code?: string | undefined; message?: string | undefined } | null;
  try {
    failure = (await supabase.rpc("erase_my_account")).error;
  } catch {
    // The call died without an answer (timeout, connection reset). The database may have finished the erasure just before
    return { error: "unconfirmed" };
  }
  if (failure) {
    // Already gone: another click or another tab finished first, that is what the person wanted
    if (failure.code !== "P0002") {
      if (failure.code === "55000" && /last admin/i.test(failure.message ?? "")) return { error: "last_admin" };
      if (failure.code === "28000") return { error: "recent_sign_in" };
      // An error WITH a code comes from the database, which rolled the whole transaction back: nothing was removed.
      // An error with no code is a request that got no answer (timeout, connection reset): the erasure may have
      // committed before the answer was lost, so the result is unknown and the person is told exactly that
      return { error: failure.code ? "save_failed" : "unconfirmed" };
    }
  }

  // The account is gone, so the tokens are dead already. Clear the cookies anyway, a failure here changes nothing
  await supabase.auth.signOut().catch(() => undefined);
  redirect({ href: "/account-deleted", locale });
  return {};
}
