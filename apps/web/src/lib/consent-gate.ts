import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { CONSENT_PATH } from "@/lib/consent-path";
import { loadShellState } from "@/lib/shell-person";

// The consent gate of the app (issue 176, ADR 0021). A signed in person whose profile has no privacy_consent_at goes to the consent
// screen. This is the experience, NOT the authority: the data is protected by row level security whether this runs or not. It runs in
// two places so that neither is the only one: the layout of /app (the first screen) and every private page (a soft navigation does
// not render the layout again). The state comes from ONE cached read of the own profile row, so a person with consent pays nothing extra.

export { CONSENT_PATH, isConsentPath, PATHNAME_HEADER } from "@/lib/consent-path";

/** Thrown by a page when the consent state cannot be read. The error page of the site shows it with a retry, the app is not shown */
export class ConsentUnreadableError extends Error {
  constructor() {
    super("consent_state_unreadable");
    this.name = "ConsentUnreadableError";
  }
}

/**
 * The first line of every private page under /app after its own session check. Only granted passes. Missing goes to the consent
 * screen. Unknown fails closed: it throws, so no health data is read or drawn on a guess. So does signed out: a page calls this AFTER
 * its own login redirect, so a signed out state here means the two reads disagree, and an inconsistency is not a reason to show data.
 */
export async function requireConsent(locale: string): Promise<void> {
  const { consent } = await loadShellState();
  if (consent === "granted") return;
  if (consent === "missing") {
    redirect({ href: CONSENT_PATH, locale });
    return;
  }
  throw new ConsentUnreadableError();
}

/** What a write action answers when it refuses. Both are fixed codes with a translated message, nothing from the request or the database */
export type WriteRefusal = "consent_required" | "unavailable";

/**
 * The first line of every server action that WRITES (issue 183, ADR 0021). A stale tab or a hand made POST must not store health data for an
 * account with no recorded consent. Returns null when the person may write, or the refusal to hand back in the state of the action.
 *   * it reads the SAME cached shell state as the layout and the pages, so a person with consent pays no extra query
 *   * it never looks at the form: the only input is the session
 *   * granted is the only way through. Missing is "consent_required". Unknown (an outage, no row, a value nobody expected) fails closed as "unavailable"
 *   * signed out sends the person to log in and refuses too (the redirect throws in a real request), so a disagreement between this read and the
 *     action's own session check can never let a write through
 * No redirect to the consent screen here: a state action shows the message next to its form, and the consent screen is outside the gate, so nothing loops
 */
export async function assertConsent(): Promise<WriteRefusal | null> {
  const { consent } = await loadShellState();
  if (consent === "granted") return null;
  if (consent === "missing") return "consent_required";
  if (consent === "signed_out") redirect({ href: "/login", locale: await getLocale() });
  return "unavailable";
}

/**
 * The same check for an action that returns nothing and works by redirecting (delete, finish, start). Missing consent opens the consent
 * screen, which is outside the gate. An unreadable state throws, so the error page of the site shows its fixed text with a retry.
 */
export async function requireConsentForAction(): Promise<void> {
  const refusal = await assertConsent();
  if (refusal === null) return;
  if (refusal === "consent_required") redirect({ href: CONSENT_PATH, locale: await getLocale() });
  // A redirect throws in a real request. If it ever returned, the action must still not go on
  throw new ConsentUnreadableError();
}
