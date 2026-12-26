import { requiresSecondFactor, roleSchema } from "@gym/shared";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { challengeHref, needsChallenge, TWO_FACTOR_ACCOUNT_PATH } from "@/lib/second-factor";
import { loadShellState } from "@/lib/shell-person";
import { createClient } from "@/lib/supabase/server";

/** Thrown when the state of the second factor cannot be read. The error page of the site shows its fixed text, no coach or admin screen is drawn on a guess */
export class SecondFactorUnreadableError extends Error {
  constructor() {
    super("second_factor_state_unreadable");
    this.name = "SecondFactorUnreadableError";
  }
}

/**
 * The first line of every coach or admin screen, after its own login redirect and requireConsent (issue 130, ADR 0041). No such screen exists
 * yet: the next one that is built must call it, and the test next to it lists the pages that do.
 *   * a coach or admin with no verified factor goes to My account to turn it on
 *   * a person with a verified factor whose session has only passed the password goes to the code, and comes back here
 *   * anything that cannot be read throws (fails closed): nothing is drawn on a guess
 * This is the experience and NOT the authority. The database refuses the coach reads and the role changes without aal2 (migration 0051), so
 * a hand made request that skips this page still reads nothing.
 */
export async function requireSecondFactor(locale: string, returnTo: string): Promise<void> {
  const { assurance } = await loadShellState();
  if (!assurance || assurance.aal === null) throw new SecondFactorUnreadableError();

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new SecondFactorUnreadableError();
  const { data, error } = await supabase.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
  const role = roleSchema.safeParse(data?.role);
  if (error || !data || !role.success) throw new SecondFactorUnreadableError();

  if (requiresSecondFactor(role.data) && assurance.verifiedFactors === 0) {
    redirect({ href: TWO_FACTOR_ACCOUNT_PATH, locale: locale || (await getLocale()) });
    throw new SecondFactorUnreadableError();
  }
  if (needsChallenge(assurance)) {
    redirect({ href: challengeHref(returnTo), locale });
    throw new SecondFactorUnreadableError();
  }
  // A coach or admin must be at aal2 to reach a coach or admin screen. A person who is not one has nothing to prove here
  if (requiresSecondFactor(role.data) && assurance.aal !== "aal2") throw new SecondFactorUnreadableError();
}
