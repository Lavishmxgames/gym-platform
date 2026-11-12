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
