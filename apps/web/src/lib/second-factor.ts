import { safeRedirectPath } from "@gym/shared";

// The second factor (TOTP) of ADR 0041. This file only holds what is pure: the paths and the reading of what Supabase says about the
// session. It decides nothing about access. The database is the authority: coach reads and role changes need the claim aal2 in the token
// (migration 0050). The screens only send people where they need to go.

/** The challenge after the password, outside /app so the layout of the app never loops on it */
export const SECOND_FACTOR_PATH = "/second-factor";
/** Where a person turns the second factor on and off, inside My account */
export const TWO_FACTOR_ACCOUNT_PATH = "/app/account/two-factor";

export type Assurance = {
  /** The level of the token the person holds now: aal1 after the password, aal2 after a verified code. Null when it cannot be read */
  aal: "aal1" | "aal2" | null;
  /** The factors of type totp that are verified. Unverified ones (an enrollment never finished) count for nothing */
  verifiedFactors: number;
};

type FactorLike = { factor_type?: unknown; status?: unknown; id?: unknown };

/** The verified TOTP factors of the user object that Supabase returned. Anything of an unexpected shape is left out */
export function verifiedTotpFactors(user: { factors?: unknown } | null | undefined): FactorLike[] {
  if (!user || !Array.isArray(user.factors)) return [];
  return (user.factors as FactorLike[]).filter((factor) => factor && factor.factor_type === "totp" && factor.status === "verified");
}

/** Reads the level from the claims of a token that getClaims() verified. Anything else is null: unknown, never aal2 */
export function aalOf(claims: unknown): Assurance["aal"] {
  const value = claims && typeof claims === "object" ? (claims as { aal?: unknown }).aal : undefined;
  return value === "aal1" || value === "aal2" ? value : null;
}

export function assuranceOf(user: { factors?: unknown } | null | undefined, claims: unknown): Assurance {
  return { aal: aalOf(claims), verifiedFactors: verifiedTotpFactors(user).length };
}

/** The person has a verified factor and the session has not passed it yet. An unreadable level is NOT a reason to challenge: the database refuses either way */
export function needsChallenge(assurance: Assurance | null | undefined): boolean {
  return !!assurance && assurance.verifiedFactors > 0 && assurance.aal === "aal1";
}

/** `/es/app/log` becomes `/app/log`: the router adds the language again */
export function stripLocale(pathname: string): string {
  return pathname.replace(/^\/(?:es|en)(?=\/|$)/, "") || "/";
}

/** Where to go after the code. Only a path inside the app is believed, anything else is the home of the app */
export function afterChallengePath(input: unknown): string {
  const path = safeRedirectPath(typeof input === "string" ? stripLocale(input) : input, "/app");
  return path === "/app" || path.startsWith("/app/") || path.startsWith("/app?") ? path : "/app";
}

/** The address of the challenge, with the page to come back to */
export function challengeHref(next: string): { pathname: string; query: { next: string } } {
  return { pathname: SECOND_FACTOR_PATH, query: { next: afterChallengePath(next) } };
}

/**
 * What Supabase sends as the QR code is an SVG as a data URL (or only the SVG text, depending on the version). An image tag takes it as
 * a picture, which never runs a script. Anything that is not an SVG of a sane size is dropped: the text secret still works.
 */
export function qrImageSource(qr: unknown): string | null {
  if (typeof qr !== "string" || qr.length === 0 || qr.length > 20000) return null;
  const source = qr.startsWith("data:image/svg+xml") ? qr : qr.trimStart().startsWith("<svg") ? `data:image/svg+xml;utf-8,${qr}` : null;
  return source;
}
