"use server";

import { credentialsSchema } from "@gym/shared";
import { getLocale } from "next-intl/server";
import { headers } from "next/headers";
import { redirect } from "@/i18n/navigation";
import { trustedOrigin } from "@/lib/origin";
import { createClient } from "@/lib/supabase/server";

export type AuthState = {
  error?: "invalid_input" | "invalid_credentials" | "signup_failed" | "rate_limited" | "unavailable";
  notice?: "check_email";
};

type AuthFailure = { status?: number | undefined };

/**
 * Too many requests, an outage and a rejected request are different things for the person.
 * A missing status means the request never reached Supabase.
 */
function classify(error: AuthFailure, rejected: "invalid_credentials" | "signup_failed"): NonNullable<AuthState["error"]> {
  if (error.status === 429) return "rate_limited";
  if (error.status === undefined || error.status >= 500) return "unavailable";
  return rejected;
}

function readCredentials(formData: FormData) {
  return credentialsSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
}

/** The same message for a wrong email and a wrong password, so nobody can find out which emails exist. */
export async function signInAction(_previous: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = readCredentials(formData);
  if (!parsed.success) return { error: "invalid_input" };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: classify(error, "invalid_credentials") };

  redirect({ href: "/app", locale: await getLocale() });
  return {};
}

/**
 * Always answers "check your email" when the request is valid, whether or not the email already has an
 * account, Supabase does the same. The confirmation link comes back through /auth/callback.
 */
export async function signUpAction(_previous: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = readCredentials(formData);
  if (!parsed.success) return { error: "invalid_input" };

  const locale = await getLocale();
  const origin = trustedOrigin(await headers());
  const next = encodeURIComponent(`/${locale}/app`);

  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    ...parsed.data,
    // Without a trusted origin Supabase uses its Site URL
    options: origin ? { emailRedirectTo: `${origin}/auth/callback?next=${next}` } : {},
  });

  if (error) return { error: classify(error, "signup_failed") };
  return { notice: "check_email" };
}

export async function signOutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect({ href: "/", locale: await getLocale() });
}
