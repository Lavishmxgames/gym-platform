import { ConsentScreen } from "@/components/consent-screen";
import { ConsentUnavailable } from "@/components/consent-unavailable";
import { redirect } from "@/i18n/navigation";
import { loadShellState } from "@/lib/shell-person";

type Props = { params: Promise<{ locale: string }> };

/**
 * The consent screen (issue 176, ADR 0021): where a signed in person whose account has no privacy consent lands, for example an account
 * made from the dashboard. It asks for ONE thing, the checkbox of the sign up wording, and offers a way out for whoever does not accept:
 * sign out, download the data, delete the account. The layout does not redirect from here and the pages do not render without the
 * consent. A person who already has it goes to the app. Nothing is read from the address and no health data is read here.
 */
export default async function ConsentPage({ params }: Props) {
  const { locale } = await params;
  const { consent } = await loadShellState();

  if (consent === "signed_out") {
    redirect({ href: "/login", locale });
    return null;
  }
  if (consent === "granted") {
    redirect({ href: "/app", locale });
    return null;
  }
  // The layout already shows this state, this keeps the page safe when it is rendered on its own
  if (consent === "unknown") return <ConsentUnavailable />;

  return <ConsentScreen />;
}
