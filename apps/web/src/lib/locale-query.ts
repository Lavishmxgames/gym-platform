import { SIGNED_OUT_EVERYWHERE } from "./signed-out-notice";

/**
 * The only query flags a language switch keeps, each with the one value the page believes: the banner of a password reset, the saved
 * message and the signed out everywhere notice. Anything else in the address is dropped, so the menu never copies a value of the person
 * (or of an attacker) into a link.
 */
export const KEPT_QUERY = { reset: "1", saved: "1", signedout: SIGNED_OUT_EVERYWHERE } as const;

/** The path with the allowlisted flags, for the link of the other language. `search` is whatever `useSearchParams` gives, or null */
export function pathWithKeptQuery(pathname: string, search: { get(name: string): string | null } | null): string {
  const kept = Object.entries(KEPT_QUERY)
    .filter(([name, value]) => search?.get(name) === value)
    .map(([name, value]) => `${name}=${value}`);
  return kept.length > 0 ? `${pathname}?${kept.join("&")}` : pathname;
}
