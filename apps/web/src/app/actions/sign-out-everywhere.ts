"use server";

import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { assertConsent, type WriteRefusal } from "@/lib/consent-gate";
import { SIGNED_OUT_EVERYWHERE } from "@/lib/signed-out-notice";
import { createClient } from "@/lib/supabase/server";

export type SignOutEverywhereState = {
  error?: WriteRefusal | "rate_limited" | "failed";
};

/** The session is truly missing or refused: the library error for no session, or a 401 or 403 from Supabase */
function isMissingSession(error: { name?: string | undefined; status?: number | undefined }): boolean {
  return error.name === "AuthSessionMissingError" || error.status === 401 || error.status === 403;
}

/**
 * Signs the person out on every device, this one included (issue 196). Supabase Auth `scope: "global"` revokes ALL the refresh tokens
 * of the user, so no device can renew its session. It does NOT revoke the access tokens already issued: a copied one still works until
 * it expires (the JWT lifetime of the project, one hour by default). The screen says so, see docs/auth.md.
 *
 * Order: the consent check first (the same first line as every write action, ADR 0021), then the session confirmed with getUser(), which asks
 * Supabase. There is no parameter and no form to read (the signature is what useActionState accepts): the only thing the call acts on is the session of the request.
 *
 * It asks for no password and no recent sign in, on purpose. Export and erase need them because they take data out or destroy it, and a
 * stolen session must not do that. This only closes sessions: nothing is lost, and the owner gets back in with the password. The worst a
 * thief can do is lock the owner out for a moment, but the thief's own session dies with it and cannot change the password or the
 * email without the current password, so it is a nuisance and not a takeover. Asking for the password would also spend attempts of the
 * counter and the CAPTCHA of the other forms, and would block the person who is locked in a lost phone scenario with a reset link.
 *
 * A failure is never reported as done. The library removes the cookies of THIS browser even when the call to Supabase fails, so the person
 * may be signed out here while other devices stay open: the state says exactly that and nobody is sent to login as if it had worked.
 * Only success redirects, and the redirect is the last thing that happens.
 */
export async function signOutEverywhereAction(): Promise<SignOutEverywhereState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };

  const locale = await getLocale();
  const supabase = await createClient();
  let session: Awaited<ReturnType<typeof supabase.auth.getUser>>;
  try {
    session = await supabase.auth.getUser();
  } catch {
    // No answer from Supabase says nothing about the session: it is not "signed out", so nothing is closed and nobody is sent to login
    return { error: "failed" };
  }
  const { data, error: sessionError } = session;
  if (sessionError) {
    // Only a session that is really gone goes to login. A network failure, a 5xx or a 429 must not look like success
    if (!isMissingSession(sessionError)) return { error: sessionError.status === 429 ? "rate_limited" : "failed" };
    redirect({ href: "/login", locale });
    return {};
  }
  if (!data.user) {
    redirect({ href: "/login", locale });
    return {};
  }

  let failure: { status?: number | undefined } | null;
  try {
    failure = (await supabase.auth.signOut({ scope: "global" })).error;
  } catch {
    // The call died without an answer: nothing is known about the other devices
    return { error: "failed" };
  }
  if (failure) return { error: failure.status === 429 ? "rate_limited" : "failed" };

  redirect({ href: { pathname: "/login", query: { signedout: SIGNED_OUT_EVERYWHERE } }, locale });
  return {};
}
