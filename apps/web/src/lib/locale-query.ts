/**
 * The only query flags a language switch keeps: the banner of a password reset and the saved message. Anything else in the address is
 * dropped, so the menu never copies a value of the person (or of an attacker) into a link. Each flag is kept only with the value 1.
 */
export const KEPT_QUERY = ["reset", "saved"] as const;

/** The path with the allowlisted flags, for the link of the other language. `search` is whatever `useSearchParams` gives, or null */
export function pathWithKeptQuery(pathname: string, search: { get(name: string): string | null } | null): string {
  const kept = KEPT_QUERY.filter((name) => search?.get(name) === "1").map((name) => `${name}=1`);
  return kept.length > 0 ? `${pathname}?${kept.join("&")}` : pathname;
}
