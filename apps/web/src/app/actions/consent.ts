"use server";

import { PRIVACY_CONSENT_FIELD, PRIVACY_NOTICE_VERSION, privacyConsentSchema } from "@gym/shared";
import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

export type ConsentActionState = { error?: "consent_required" | "save_failed" | "unavailable" };

/**
 * Records the privacy consent of the signed in person (issue 176, ADR 0021), for an account that has none, then opens the app.
 *   * the box is checked here, on the server: a request made by hand without it is refused and nothing is called
 *   * the version is the constant of the code, never a value from the form. The moment is the clock of the database
 *   * the person is the session: the RPC reads auth.uid(), this sends no id. It writes only where the consent is NULL, so a second
 *     click or a second tab changes nothing and still lands in the app
 *   * nothing travels in the address, and nothing is written as user metadata: this is the only way a consent is made after sign up
 *   * it must NEVER call loadShellState, requireConsent or assertConsent before the RPC: this is the way out of the gate, and a person
 *     with no consent would be refused by the very check that this action exists to satisfy
 */
export async function recordConsentAction(_previous: ConsentActionState, formData: FormData): Promise<ConsentActionState> {
  if (!privacyConsentSchema.safeParse(formData.get(PRIVACY_CONSENT_FIELD)).success) return { error: "consent_required" };

  const locale = await getLocale();
  const supabase = await createClient();

  let signedIn = true;
  try {
    const { data } = await supabase.auth.getUser();
    if (!data.user) {
      signedIn = false;
    } else {
      const { error } = await supabase.rpc("record_privacy_consent", { p_version: PRIVACY_NOTICE_VERSION });
      // 42501 is "not signed in" for the function. Any other answer from the database is a failure to save, no answer is an outage
      if (error?.code === "42501") signedIn = false;
      else if (error) return { error: error.code ? "save_failed" : "unavailable" };
    }
  } catch {
    return { error: "unavailable" };
  }

  if (!signedIn) {
    redirect({ href: "/login", locale });
    return {};
  }
  revalidatePath(`/${locale}/app`, "layout");
  redirect({ href: "/app", locale });
  return {};
}
