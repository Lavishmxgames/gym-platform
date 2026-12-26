"use server";

import { factorIdSchema, MAX_VERIFIED_FACTORS, mfaConfirmSchema, mfaEnrollSchema, requiresSecondFactor, roleSchema } from "@gym/shared";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { assertConsent, type WriteRefusal } from "@/lib/consent-gate";
import { classifyMfaFailure, type MfaFailure } from "@/lib/mfa-error";
import { aalOf, qrImageSource, TWO_FACTOR_ACCOUNT_PATH, verifiedTotpFactors } from "@/lib/second-factor";
import { createClient } from "@/lib/supabase/server";

// Turn the second factor on and off in My account (issue 130, ADR 0041). Every action starts with the consent check like the other writes,
// then confirms the person with getUser(). The ids that come back from the screen are UUIDs and must be factors of THIS person, because the
// Supabase call acts on the id it is given. Answers are fixed codes. The secret and the QR are returned only by the action that makes them,
// to the person who asked, and are never logged.

type FactorUser = { id: string; factors?: unknown };
type Factor = { id: string; status?: unknown; factor_type?: unknown };

const factorsOf = (user: FactorUser): Factor[] => (Array.isArray(user.factors) ? (user.factors as Factor[]).filter((f) => f && f.factor_type === "totp" && typeof f.id === "string") : []);

type Session = { user: FactorUser; aal: "aal1" | "aal2" | null; locale: string; supabase: Awaited<ReturnType<typeof createClient>> };

/** The person and the level of the token, or null when the request has no session (the caller redirects to login) */
async function session(): Promise<Session | "unavailable" | null> {
  const locale = await getLocale();
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      // A missing session goes to login. An outage or a refused token says nothing about the person and must not look like a sign out
      return error && error.name !== "AuthSessionMissingError" && error.status !== 401 && error.status !== 403 ? "unavailable" : null;
    }
    const claims = await supabase.auth.getClaims().catch(() => ({ data: null }));
    return { user: data.user, aal: aalOf(claims.data?.claims), locale, supabase };
  } catch {
    return "unavailable";
  }
}

/** True when this person has a role that must keep a factor. A role that cannot be read counts as required, so the last factor is never removed on a guess */
async function mustKeepFactor(current: Session): Promise<boolean> {
  try {
    const { data, error } = await current.supabase.from("profiles").select("role").eq("id", current.user.id).maybeSingle();
    if (error || !data) return true;
    const role = roleSchema.safeParse(data.role);
    return !role.success || requiresSecondFactor(role.data);
  } catch {
    return true;
  }
}

export type EnrollState =
  | { error?: WriteRefusal | "invalid_input" | "too_many" | "needs_second_factor" | "name_taken" | "rate_limited" | "unavailable"; step?: undefined }
  | { step: "scan"; factorId: string; qr: string | null; secret: string; error?: undefined };

/**
 * Step one: ask Supabase for a new TOTP factor. It is not active until the code is confirmed (step two). Abandoned attempts of this person
 * are removed first, so a screen left open does not pile up. A person who already has a verified factor needs aal2 to add another, which keeps
 * a password only session from adding a phone of its own. At most MAX_VERIFIED_FACTORS verified factors.
 */
export async function startEnrollmentAction(_previous: EnrollState, formData: FormData): Promise<EnrollState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const label = formData.get("label");
  const parsed = mfaEnrollSchema.safeParse({ label: typeof label === "string" && label.trim() !== "" ? label : undefined });
  if (!parsed.success) return { error: "invalid_input" };

  const current = await session();
  if (current === "unavailable") return { error: "unavailable" };
  if (!current) {
    redirect({ href: "/login", locale: await getLocale() });
    return { error: "unavailable" };
  }

  const verified = verifiedTotpFactors(current.user).length;
  if (verified >= MAX_VERIFIED_FACTORS) return { error: "too_many" };
  if (verified > 0 && current.aal !== "aal2") return { error: "needs_second_factor" };

  try {
    // Unverified factors of this person only: they come from the user that getUser returned
    for (const factor of factorsOf(current.user).filter((f) => f.status !== "verified")) {
      await current.supabase.auth.mfa.unenroll({ factorId: factor.id });
    }
    const { data, error } = await current.supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: parsed.data.label ?? `Authenticator ${verified + 1}` });
    if (error) {
      if (error.code === "mfa_factor_name_conflict") return { error: "name_taken" };
      const failure = classifyMfaFailure(error);
      return { error: failure === "invalid_code" ? "unavailable" : failure };
    }
    return { step: "scan", factorId: data.id, qr: qrImageSource(data.totp.qr_code), secret: data.totp.secret };
  } catch {
    return { error: "unavailable" };
  }
}

export type ConfirmState = { error?: WriteRefusal | MfaFailure | "invalid_input" };

/** Step two: the first code proves the phone has the secret. The factor becomes verified and the session aal2. It must be an unverified factor of this person */
export async function confirmEnrollmentAction(_previous: ConfirmState, formData: FormData): Promise<ConfirmState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const parsed = mfaConfirmSchema.safeParse({ factorId: formData.get("factorId"), code: formData.get("code") });
  if (!parsed.success) return { error: "invalid_input" };

  const current = await session();
  if (current === "unavailable") return { error: "unavailable" };
  if (!current) {
    redirect({ href: "/login", locale: await getLocale() });
    return { error: "unavailable" };
  }
  const own = factorsOf(current.user).find((factor) => factor.id === parsed.data.factorId && factor.status !== "verified");
  if (!own) return { error: "invalid_input" };

  let failure: { status?: number | undefined; code?: string | undefined } | null;
  try {
    failure = (await current.supabase.auth.mfa.challengeAndVerify({ factorId: own.id, code: parsed.data.code })).error;
  } catch {
    return { error: "unavailable" };
  }
  if (failure) return { error: classifyMfaFailure(failure) };

  redirect({ href: { pathname: TWO_FACTOR_ACCOUNT_PATH, query: { enrolled: "1" } }, locale: current.locale });
  return {};
}

export type RemoveState = { error?: WriteRefusal | "invalid_input" | "needs_second_factor" | "keep_one" | "rate_limited" | "unavailable" };

/**
 * Removes one factor of this person. Removing a verified factor needs aal2, so a password only session cannot take the second step away.
 * Coach and admin keep at least one: they add the new phone first and then remove the old one. A lost phone with no other factor is the
 * owner's job in the dashboard (docs/mfa.md).
 */
export async function removeFactorAction(_previous: RemoveState, formData: FormData): Promise<RemoveState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const parsed = factorIdSchema.safeParse(formData.get("factorId"));
  if (!parsed.success) return { error: "invalid_input" };

  const current = await session();
  if (current === "unavailable") return { error: "unavailable" };
  if (!current) {
    redirect({ href: "/login", locale: await getLocale() });
    return { error: "unavailable" };
  }
  const own = factorsOf(current.user).find((factor) => factor.id === parsed.data);
  if (!own) return { error: "invalid_input" };

  if (own.status === "verified") {
    if (current.aal !== "aal2") return { error: "needs_second_factor" };
    if (verifiedTotpFactors(current.user).length <= 1 && (await mustKeepFactor(current))) return { error: "keep_one" };
  }

  let failure: { status?: number | undefined } | null;
  try {
    failure = (await current.supabase.auth.mfa.unenroll({ factorId: own.id })).error;
  } catch {
    return { error: "unavailable" };
  }
  if (failure) return { error: failure.status === 429 ? "rate_limited" : "unavailable" };

  redirect({ href: { pathname: TWO_FACTOR_ACCOUNT_PATH, query: { removed: "1" } }, locale: current.locale });
  return {};
}
