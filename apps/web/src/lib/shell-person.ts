import { cache } from "react";
import type { ShellPerson } from "@/lib/person-label";
import { assuranceOf, type Assurance } from "@/lib/second-factor";
import { createClient } from "@/lib/supabase/server";

/**
 * What the layout knows about the request, from one read of the own profile row:
 *   * signed_out: no session. The pages send the person to log in, the shell only draws itself
 *   * granted: the profile has privacy_consent_at
 *   * missing: the profile is there and privacy_consent_at is NULL (an account made from the dashboard, ADR 0021)
 *   * unknown: the state could not be read (an outage, a row that is not there, a value of another type). It is treated as NOT granted:
 *     the gate fails closed, it never shows the app on a guess
 */
export type ConsentState = "signed_out" | "granted" | "missing" | "unknown";
/** `assurance` is what the same read says about the second factor (ADR 0041). It is only there when the person is signed in and the profile was read */
export type ShellState = { person: ShellPerson | null; consent: ConsentState; assurance?: Assurance };

/** The claims of the verified token, or nothing. A failure here says nothing about the consent, so it never throws */
async function readClaims(supabase: Awaited<ReturnType<typeof createClient>>): Promise<unknown> {
  try {
    const { data } = await supabase.auth.getClaims();
    return data?.claims ?? null;
  } catch {
    return null;
  }
}

/**
 * Reads the name for the avatar and the consent date. It only reads the own row, through row level security. A failed read of the
 * name gives a plain person icon, a failed read of the consent gives "unknown". This is a gate for the experience and decides nothing
 * about access: the database enforces row level security, see ADR 0007 and ADR 0021.
 * Server only: the helpers that draw the avatar are in `person-label.ts`, which the browser can import.
 */
async function readShellState(): Promise<ShellState> {
  try {
    const supabase = await createClient();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (!auth.user) {
      // No session is the normal signed out answer. Any other failure (an outage, a rejected token) says nothing about the person: unknown
      return { person: null, consent: !authError || authError.name === "AuthSessionMissingError" ? "signed_out" : "unknown" };
    }
    const { data, error } = await supabase.from("profiles").select("display_name, privacy_consent_at").eq("id", auth.user.id).maybeSingle();
    const person = { name: typeof data?.display_name === "string" ? data.display_name : null, email: auth.user.email ?? null };
    if (error || !data) return { person, consent: "unknown" };
    // The factors come with the user that getUser() just fetched, the level from the verified token. Neither costs another request to the database
    const assurance = assuranceOf(auth.user, await readClaims(supabase));
    if (data.privacy_consent_at === null) return { person, consent: "missing", assurance };
    // A date as text is the only value that counts as a consent, anything else is a state nobody expected
    return { person, consent: typeof data.privacy_consent_at === "string" && data.privacy_consent_at !== "" ? "granted" : "unknown", assurance };
  } catch {
    return { person: null, consent: "unknown" };
  }
}

/** Deduplicated within a request: the layout, the pages and anything else that asks read the row once. It selects the name and the consent date, nothing about health */
export const loadShellState = cache(readShellState);

/** The person of the top bar, from the same read. Any failure gives null */
export async function loadShellPerson(): Promise<ShellPerson | null> {
  return (await loadShellState()).person;
}
