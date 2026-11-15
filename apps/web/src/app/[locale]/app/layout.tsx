import { headers } from "next/headers";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { ConsentUnavailable } from "@/components/consent-unavailable";
import { redirect } from "@/i18n/navigation";
import { CONSENT_PATH, isConsentPath, PATHNAME_HEADER } from "@/lib/consent-gate";
import { loadNutritionPreferences } from "@/lib/nutrition-preferences";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { loadShellState } from "@/lib/shell-person";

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
  const { person, consent } = await loadShellState();

  if (consent === "unknown") return <ConsentUnavailable />;

  if (consent === "missing") {
    const pathname = (await headers()).get(PATHNAME_HEADER);
    // Without the path (the proxy always sets it) the layout cannot tell the consent screen from another page: closed, not a loop
    if (pathname === null) return <ConsentUnavailable />;
    if (!isConsentPath(pathname)) {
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
