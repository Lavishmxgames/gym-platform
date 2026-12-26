"use server";

import {
  CAPTCHA_FIELD,
  credentialsSchema,
  passwordIssueOf,
  type PasswordIssue,
  PRIVACY_CONSENT_FIELD,
  PRIVACY_METADATA,
  PRIVACY_NOTICE_VERSION,
  privacyConsentSchema,
  resetRequestSchema,
  signInSchema,
} from "@gym/shared";
import { getLocale } from "next-intl/server";
import { headers } from "next/headers";
import { redirect } from "@/i18n/navigation";
import { beginThrottle } from "@/lib/auth-throttle";
import { captchaRefusalAnswer, isCaptchaRefusal, isSignupClosed, readCaptcha } from "@/lib/captcha";
import { atLeast, MIN_RESPONSE_MS, waitUntil } from "@/lib/min-latency";
import { trustedOrigin } from "@/lib/origin";
import { SECOND_FACTOR_PATH, verifiedTotpFactors } from "@/lib/second-factor";
import { createClient } from "@/lib/supabase/server";

export type AuthState = {
  error?:
    | "invalid_input"
    | "weak_password"
    | "consent_required"
    | "invalid_credentials"
    | "signup_failed"
    | "signup_closed"
    | "captcha_required"
    | "captcha_failed"
    | "rate_limited"
    | "unavailable";
  /** What is wrong with a weak new password, only with `weak_password`. It says nothing about any account */
  passwordIssue?: PasswordIssue;
  notice?: "check_email" | "reset_sent";
};

type AuthFailure = { status?: number | undefined; code?: string | undefined };

/**
 * Too many requests, an outage and a rejected request are different things for the person.
 * A missing status means the request never reached Supabase.
 */
function classify(error: AuthFailure, rejected: "invalid_credentials" | "signup_failed"): NonNullable<AuthState["error"]> {
  if (error.status === 429) return "rate_limited";
  // A network failure comes with status 0 or with none, both mean the request did not get an answer
  if (!error.status || error.status >= 500) return "unavailable";
  return rejected;
}

function readFields(formData: FormData) {
  return { email: formData.get("email"), password: formData.get("password") };
}

/** The same message for a wrong email and a wrong password, so nobody can find out which emails exist. */
export async function signInAction(_previous: AuthState, formData: FormData): Promise<AuthState> {
  // Sign in does not apply the password policy: an older account may have a shorter password
  const parsed = signInSchema.safeParse(readFields(formData));
  if (!parsed.success) return { error: "invalid_input" };
  // With the CAPTCHA on, a missing token stops here: Supabase would refuse the call and it would only count as an attempt
  const captcha = readCaptcha(formData.get(CAPTCHA_FIELD));
  if (!captcha.ok) return { error: "captcha_required" };

  const supabase = await createClient();
  // The limit per account and per address comes before the call, and answers the same for an email with an account and one without
  // (migration 0049, ADR 0044). A refused attempt is not sent to Supabase at all
  const throttle = await beginThrottle(supabase, "sign_in", parsed.data.email, await headers());
  if (!throttle.ok) return { error: throttle.reason };
  const started = Date.now();
  const { data, error } = await supabase.auth.signInWithPassword({ ...parsed.data, ...(captcha.options.captchaToken ? { options: captcha.options } : {}) });
  if (error) {
    if (isCaptchaRefusal(error)) return { error: captchaRefusalAnswer() };
    const failure = classify(error, "invalid_credentials");
    // Supabase checks the CAPTCHA before the password, so a wrong password here means a solved challenge was spent on it.
    // An unknown email and a wrong password both count, so the counter says nothing about which emails exist
    if (failure === "invalid_credentials") await throttle.record();
    // An unknown email and a wrong password both end here. The rejection waits for the floor, so the time does not tell
    // them apart if Supabase answers one faster than the other. A successful sign in is never slowed
    if (failure === "invalid_credentials") await waitUntil(started, MIN_RESPONSE_MS);
    return { error: failure };
  }

  // An account without a privacy consent goes straight to the consent screen, which avoids a chained redirect (action to /app, then the
  // layout to /app/consent). That chain left the browser requesting the consent page nonstop (issue 56). A loop with the same symptom was
  // reproduced on a production build and fixed in the layout (issue 231). This avoids the extra step. Only the destination is chosen here, the gate in the layout
  // and in every page still decides, and a read that fails falls back to /app
  const locale = await getLocale();
  // A person with a verified second factor has a session at aal1 right now. The code comes before anything else (issue 130, ADR 0041). The
  // consent gate still runs in the app afterwards. The layout of the app asks again, so a person who skips this step is stopped there too
  if (verifiedTotpFactors(data?.user).length > 0) {
    redirect({ href: SECOND_FACTOR_PATH, locale });
    return {};
  }
  redirect({ href: (await consentMissing(supabase, data?.user?.id)) ? "/app/consent" : "/app", locale });
  return {};
}

/** True only when the own profile row is readable and has no privacy_consent_at.
 * Missing means exactly null, the same rule as lib/shell-person.ts (no row, an error or any other value is NOT missing).
 * Any other answer is false, so the gate of the app decides */
async function consentMissing(supabase: Awaited<ReturnType<typeof createClient>>, userId: string | undefined): Promise<boolean> {
  if (!userId) return false;
  try {
    const { data, error } = await supabase.from("profiles").select("privacy_consent_at").eq("id", userId).maybeSingle();
    return !error && data !== null && data.privacy_consent_at === null;
  } catch {
    return false;
  }
}

/**
 * Always answers "check your email" when the request is valid, whether or not the email already has an
 * account, Supabase does the same. The confirmation link comes back through /auth/callback.
 */
export async function signUpAction(_previous: AuthState, formData: FormData): Promise<AuthState> {
  // The password policy is checked here, before anything is sent, so the answer is the same for every email
  const parsed = credentialsSchema.safeParse(readFields(formData));
  if (!parsed.success) {
    const passwordIssue = passwordIssueOf(parsed.error);
    return passwordIssue ? { error: "weak_password", passwordIssue } : { error: "invalid_input" };
  }
  // The box is checked here too, on the server: a browser without JavaScript or a hand made request skips the page.
  // Nothing is sent to Supabase without it, see ADR 0012
  if (!privacyConsentSchema.safeParse(formData.get(PRIVACY_CONSENT_FIELD)).success) return { error: "consent_required" };
  const captcha = readCaptcha(formData.get(CAPTCHA_FIELD));
  if (!captcha.ok) return { error: "captcha_required" };

  const locale = await getLocale();
  const origin = trustedOrigin(await headers());
  const next = encodeURIComponent(`/${locale}/app`);

  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    ...parsed.data,
    // Without a trusted origin Supabase uses its Site URL
    options: {
      ...captcha.options,
      ...(origin ? { emailRedirectTo: `${origin}/auth/callback?next=${next}` } : {}),
      // The database trigger copies these into the profile with its own clock, and checks them again (migration 0023)
      data: { [PRIVACY_METADATA.consent]: true, [PRIVACY_METADATA.version]: PRIVACY_NOTICE_VERSION },
    },
  });

  if (error) {
    // New users are not allowed (the pilot is by invitation). Supabase answers this before it looks at the email, so it is
    // the same for an address with an account and for one without, and says nothing about who is registered
    if (isSignupClosed(error)) return { error: "signup_closed" };
    // The password setting of the Supabase panel (length, character types, leaked passwords) refuses it. The answer
    // is about the password alone, so it says nothing about the email
    if (error.code === "weak_password") return { error: "weak_password" };
    return { error: isCaptchaRefusal(error) ? captchaRefusalAnswer() : classify(error, "signup_failed") };
  }
  return { notice: "check_email" };
}

/**
 * Sends the link to choose a new password. Answers the same whether or not the email has an account, so nobody can
 * find out which emails exist. Only too many requests and an outage are told apart, they say nothing about the email.
 * The link comes back through /auth/callback, which exchanges the code for a session and then opens the account page,
 * where the new password is typed. The code only works in the browser that asked for it.
 */
export async function requestPasswordResetAction(_previous: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = resetRequestSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) return { error: "invalid_input" };
  const captcha = readCaptcha(formData.get(CAPTCHA_FIELD));
  if (!captcha.ok) return { error: "captcha_required" };

  const locale = await getLocale();
  const origin = trustedOrigin(await headers());
  // Without a trusted origin the link would land on the Site URL and never be exchanged, so nothing is sent
  if (!origin) return { error: "unavailable" };
  const next = encodeURIComponent(`/${locale}/app/account?reset=1`);

  const supabase = await createClient();
  // At most 5 requests per email and 15 per address in an hour, kept in the database. The same answer for every email, see ADR 0044
  const throttle = await beginThrottle(supabase, "recovery", parsed.data.email, await headers());
  if (!throttle.ok) return { error: throttle.reason };
  // An address with an account makes Supabase send an email, which takes longer than answering for one without it.
  // The answer waits for a floor so that the time does not tell them apart, see lib/min-latency.ts
  const { error } = await atLeast(MIN_RESPONSE_MS, () =>
    supabase.auth.resetPasswordForEmail(parsed.data.email, {
      redirectTo: `${origin}/auth/callback?next=${next}`,
      ...captcha.options,
    }),
  );
  // A request that Supabase refused for the CAPTCHA does not count: no solved challenge, no cost for the account
  if (!(error && isCaptchaRefusal(error))) await throttle.record();
  if (error) {
    // Supabase checks the CAPTCHA before it looks at the email, so refusing it says nothing about who has an account
    if (isCaptchaRefusal(error)) return { error: captchaRefusalAnswer() };
    // Supabase limits one email per minute per address, and only for an address that has an account. Telling that
    // limit apart would show which emails exist, so it gets the same answer as a sent link. The limit per
    // client address says nothing about the email and is reported.
    if (error.code === "over_email_send_rate_limit") return { notice: "reset_sent" };
    const failure = classify(error, "signup_failed");
    if (failure === "rate_limited" || failure === "unavailable") return { error: failure };
  }
  return { notice: "reset_sent" };
}

/**
 * Closes the session of THIS device only. The scope is explicit because the default of supabase-js is "global", which would close every
 * device and make "Sign out on all devices" in My account (issue 196) the same button. That one has its own action.
 */
export async function signOutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect({ href: "/", locale: await getLocale() });
}
