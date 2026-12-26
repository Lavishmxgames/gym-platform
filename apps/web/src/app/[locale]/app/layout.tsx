import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { ConsentRedirect } from "@/components/consent-redirect";
import { ConsentUnavailable } from "@/components/consent-unavailable";
import { getPathname, redirect } from "@/i18n/navigation";
import { CONSENT_PATH, isConsentPath, PATHNAME_HEADER } from "@/lib/consent-gate";
import { loadNutritionPreferences } from "@/lib/nutrition-preferences";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { challengeHref, needsChallenge } from "@/lib/second-factor";
import { loadShellState } from "@/lib/shell-person";

/** What the browser says it is asking for. `document` is a full page load, anything else is read by the router of the app */
const FETCH_DESTINATION_HEADER = "sec-fetch-dest";

/**
 * Frame of every page under /app. It draws navigation and reads the display name, the email for the avatar of the top bar and the date of the
 * privacy consent. It authorizes nothing: each page asks for the signed in person and the database enforces row level security, see ADR 0007
 * and ADR 0014.
 *
 * The consent gate (issue 176, ADR 0021) is the experience, not the authority. A signed in person without a consent is sent to
 * /app/consent, which is the only page that renders without one, and it is drawn without the navigation. A state that cannot be read
 * fails closed: an error state with a retry, never the app. The pages run the same check themselves (lib/consent-gate.ts), because a
 * layout does not render again on a soft navigation. The account export and delete routes and sign out do not pass through this layout.
 */
export default async function AppLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const { person, consent, assurance } = await loadShellState();

  // The second factor (issue 130, ADR 0041). A person with a verified factor whose session has only passed the password, for example after the
  // link of a password reset, is asked for the code before the app. Like the consent, this is the experience and not the authority: the
  // database refuses the coach and admin paths without aal2 whatever this does. Only a full page load redirects, for the same reason as below
  if (needsChallenge(assurance)) {
    const request = await headers();
    if (request.get(FETCH_DESTINATION_HEADER) === "document") {
      redirect({ href: challengeHref(request.get(PATHNAME_HEADER) ?? "/app"), locale });
      return null;
    }
  }

  if (consent === "unknown") return <ConsentUnavailable />;

  if (consent === "missing") {
    const request = await headers();
    const pathname = request.get(PATHNAME_HEADER);
    // Without the path (the proxy always sets it) the layout cannot tell the consent screen from another page: closed, not a loop
    if (pathname === null) return <ConsentUnavailable />;
    if (!isConsentPath(pathname)) {
      // Only a full page load may redirect from here. In an answer for the router, such as the one after a server action redirects into
      // /app, the browser keeps the redirect as the content of this layout and asks for the consent screen without end (issue 231)
      if (request.get(FETCH_DESTINATION_HEADER) !== "document") {
        const t = await getTranslations({ locale, namespace: "Consent" });
        return <ConsentRedirect href={getPathname({ href: CONSENT_PATH, locale })} title={t("title")} label={t("open")} />;
      }
      redirect({ href: CONSENT_PATH, locale });
      return null;
    }
    return <>{children}</>;
  }

  // The fifth entry of the navigation exists only when nutrition is on. A preference that cannot be read is off: no entry, fail closed (ADR 0029)
  // With the release switch off nothing is read at all (ADR 0029 addendum)
  const nutritionOn = nutritionFeatureEnabled() && (await loadNutritionPreferences()).status === "on";
  return (
    <AppShell person={person} nutritionOn={nutritionOn}>
      {children}
    </AppShell>
  );
}
