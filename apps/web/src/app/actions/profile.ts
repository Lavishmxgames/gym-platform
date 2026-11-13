"use server";

import { profileSettingsSchema, toProfileUpdate } from "@gym/shared";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { assertConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";

export type ProfileState = {
  error?: "consent_required" | "invalid_input" | "save_failed" | "unavailable";
  saved?: boolean;
};

/**
 * Saves the settings of the signed in person. A change of profile is a sensitive write, so the person is
 * confirmed with getUser(), which asks Supabase, and not only with the claims of the token. The update is
 * filtered by their own id and the database allows only some columns, see packages/db.
 */
export async function saveProfileAction(_previous: ProfileState, formData: FormData): Promise<ProfileState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const parsed = profileSettingsSchema.safeParse({
    displayName: formData.get("displayName") ?? "",
    locale: formData.get("locale"),
    weightUnit: formData.get("weightUnit"),
    distanceUnit: formData.get("distanceUnit"),
    timeZone: formData.get("timeZone"),
    // A checkbox sends "on" when it is checked and nothing when it is not
    hideWeight: formData.get("hideWeight") === "on",
  });
  if (!parsed.success) return { error: "invalid_input" };

  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    redirect({ href: "/login", locale: await getLocale() });
    return {};
  }

  const { data, error } = await supabase
    .from("profiles")
    .update(toProfileUpdate(parsed.data))
    .eq("id", auth.user.id)
    .select("id");

  if (error) return { error: error.code === undefined || error.code.startsWith("5") ? "unavailable" : "save_failed" };
  // Row level security hides rows that are not yours instead of failing, so no row back means no change
  if (!data || data.length !== 1) return { error: "save_failed" };

  // The language is part of the address, so a change of language moves to the same page (My account, where the settings live) in the new one
  redirect({ href: "/app/account?saved=1", locale: parsed.data.locale });
  return { saved: true };
}
