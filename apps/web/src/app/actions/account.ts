"use server";

import { emailChangeSchema, newPasswordSchema, PASSWORD_MAX_LENGTH, utf8ByteLength } from "@gym/shared";
import { getLocale } from "next-intl/server";
import { headers } from "next/headers";
import { redirect } from "@/i18n/navigation";
import { trustedOrigin } from "@/lib/origin";
import { createClient } from "@/lib/supabase/server";

export type PasswordState = {
  error?: "invalid_input" | "same_password" | "weak_password" | "rate_limited" | "save_failed" | "unavailable";
  saved?: boolean;
  /** The password changed but the other sessions could not be closed, the person must know */
  othersOpen?: boolean;
};

export type EmailState = {
  error?: "invalid_input" | "wrong_password" | "rate_limited" | "save_failed" | "unavailable";
  notice?: "email_change_sent";
};

type AuthFailure = { status?: number | undefined; code?: string | undefined };

/** A missing status means the request never reached Supabase. */
function classify(error: AuthFailure): "rate_limited" | "unavailable" | "other" {
  if (error.status === 429) return "rate_limited";
  // A network failure comes with status 0 or with none, both mean the request did not get an answer
  if (!error.status || error.status >= 500) return "unavailable";
  return "other";
}

async function signedInUser() {
  const supabase = await createClient();
  // A change of credentials is a write, so the person is confirmed with getUser(), which asks Supabase
  const { data, error } = await supabase.auth.getUser();
  return { supabase, user: error ? null : data.user };
}

/**
 * Sets a new password for the signed in person. It is used after the link of a reset, which opens a session, and
 * from the account page. The other sessions are closed afterwards so a stolen session does not outlive the change.
 */
export async function updatePasswordAction(_previous: PasswordState, formData: FormData): Promise<PasswordState> {
  const parsed = newPasswordSchema.safeParse({ password: formData.get("password"), confirm: formData.get("confirm") });
  if (!parsed.success) return { error: "invalid_input" };

  const { supabase, user } = await signedInUser();
  if (!user) {
    redirect({ href: "/login", locale: await getLocale() });
    return {};
  }

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    const kind = classify(error);
    if (kind !== "other") return { error: kind };
    if (error.code === "same_password") return { error: "same_password" };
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
 * account: a stolen session alone must not be enough to take it over. Supabase sends a link to confirm and, with
 * secure email change on, to the old address too. The answer is the same whether or not the new address already
 * has an account, including when Supabase limits the emails, which it only does for an address that exists.
 * A small difference in time between the two cases remains, see docs/auth.md.
 */
export async function changeEmailAction(_previous: EmailState, formData: FormData): Promise<EmailState> {
  const parsed = emailChangeSchema.safeParse({ email: formData.get("email") });
  // The current password only has to be there and fit bcrypt, an older account may have a shorter one than we ask now
  const current = formData.get("currentPassword");
  if (!parsed.success || typeof current !== "string" || current === "" || utf8ByteLength(current) > PASSWORD_MAX_LENGTH) {
    return { error: "invalid_input" };
  }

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
  const next = encodeURIComponent(`/${locale}/app/account`);

  // Proves that the person at the keyboard knows the password, not only that the session is open
  const proof = await supabase.auth.signInWithPassword({ email: user.email, password: current });
  if (proof.error) {
    const kind = classify(proof.error);
    if (kind !== "other") return { error: kind };
    return { error: proof.error.code === "invalid_credentials" ? "wrong_password" : "save_failed" };
  }
  // The proof opened a new session and the old one stays alive without a cookie. Closing the others also ends a
  // stolen session. A failure here does not stop the change
  await supabase.auth.signOut({ scope: "others" }).catch(() => undefined);

  const { error } = await supabase.auth.updateUser(
    { email: parsed.data.email },
    { emailRedirectTo: `${origin}/auth/callback?next=${next}` },
  );
  if (error) {
    const sameAsSent = error.code === "email_exists" || error.code === "over_email_send_rate_limit";
    const kind = classify(error);
    if (kind !== "other" && !sameAsSent) return { error: kind };
    // An address that already has an account, or the limit of emails of Supabase, which only applies to an address
    // that exists, look the same as a sent link. Anything else is a rejected change
    if (error.code !== "email_exists" && error.code !== "over_email_send_rate_limit") return { error: "save_failed" };
  }
  return { notice: "email_change_sent" };
}
