"use server";

import { mfaChallengeSchema } from "@gym/shared";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { classifyMfaFailure, type MfaFailure } from "@/lib/mfa-error";
import { afterChallengePath, verifiedTotpFactors } from "@/lib/second-factor";
import { createClient } from "@/lib/supabase/server";

export type SecondFactorState = { error?: MfaFailure | "invalid_input" | "session_expired" };

/**
 * The second step of sign in (issue 130, ADR 0041): the code of the authenticator app. The session becomes aal2 and the new tokens are
 * written to the cookies of this request by the client. It is open to the consent gate on purpose: it is part of signing in, and the person
 * without a consent still has to reach the consent screen.
 *   * the person is confirmed with getUser() first. No session sends to login and refuses
 *   * the factor is one of the verified factors of THIS person (the user that getUser returned), never a bare id from the form. Without an id the first one is used
 *   * the code is six digits (spaces are ignored), nothing else reaches Supabase
 *   * the answer is one of a few fixed codes. Supabase limits the tries of a code, the app does not count them on its own
 * `next` only moves inside the app (afterChallengePath). The redirect is the last thing that happens.
 */
export async function verifySecondFactorAction(_previous: SecondFactorState, formData: FormData): Promise<SecondFactorState> {
  const locale = await getLocale();
  const supabase = await createClient();
  let user: { id: string; factors?: unknown } | null;
  try {
    const { data, error } = await supabase.auth.getUser();
    user = error ? null : data.user;
  } catch {
    return { error: "unavailable" };
  }
  if (!user) {
    redirect({ href: "/login", locale });
    return { error: "session_expired" };
  }

  const fields = { factorId: formData.get("factorId") || undefined, code: formData.get("code") };
  const parsed = mfaChallengeSchema.safeParse(fields);
  if (!parsed.success) return { error: "invalid_input" };

  const factors = verifiedTotpFactors(user) as { id: string }[];
  const factorId = parsed.data.factorId ?? factors[0]?.id;
  // Only a factor that is verified and belongs to this person. Someone without one has nothing to prove
  if (!factorId || !factors.some((factor) => factor.id === factorId)) return { error: "invalid_input" };

  let failure: { status?: number | undefined; code?: string | undefined } | null;
  try {
    failure = (await supabase.auth.mfa.challengeAndVerify({ factorId, code: parsed.data.code })).error;
  } catch {
    return { error: "unavailable" };
  }
  if (failure) return { error: classifyMfaFailure(failure) };

  redirect({ href: afterChallengePath(formData.get("next")), locale });
  return {};
}
