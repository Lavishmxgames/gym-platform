// Constants of the consent gate that the proxy also needs (issue 176, ADR 0021). Kept apart from lib/consent-gate.ts on purpose: this file
// imports nothing, so the proxy does not pull the session client and the navigation into its bundle.

/** The consent screen, as a route of the app (locale aware) */
export const CONSENT_PATH = "/app/consent";

/** Request header with the path of the page, set by the proxy on every request (and overwritten if the client sends it) */
export const PATHNAME_HEADER = "x-gym-pathname";

/** True for the consent screen in any locale, with or without a trailing slash. The layout does not redirect on it, or it would loop */
export const isConsentPath = (pathname: string | null | undefined): boolean => typeof pathname === "string" && /^(?:\/(?:es|en))?\/app\/consent\/?$/.test(pathname);
