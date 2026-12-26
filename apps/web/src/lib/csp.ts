/**
 * Content Security Policy with a nonce per request, see ADR 0008.
 *
 * The policy starts in report only mode. Set CSP_ENFORCE=true to block instead of only report.
 * `strict-dynamic` lets the scripts that carry the nonce load the Next.js chunks, so no host list is needed.
 */

export const CSP_REPORT_PATH = "/api/csp-report";

/** The only third party host the policy can ever name, see ADR 0020. */
export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

export function isCspEnforced(env: Record<string, string | undefined> = process.env): boolean {
  return env.CSP_ENFORCE === "true";
}

export function cspHeaderName(enforced: boolean): string {
  return enforced ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only";
}

/**
 * `turnstile` adds the one host of the optional Cloudflare Turnstile CAPTCHA (ADR 0020) to exactly two directives:
 * frame-src (the widget is an iframe) and connect-src (the widget calls its own host). script-src does not get it: the
 * api.js script is added with the nonce, and `strict-dynamic` makes browsers ignore a host list there anyway. It is on only when NEXT_PUBLIC_TURNSTILE_SITE_KEY is set, and it applies to every page and not
 * only to the access screens: a client side navigation keeps the policy of the page that was loaded first, so a person
 * who arrives at the home page and then opens sign in would otherwise be blocked. With it off the policy is the same
 * as before, frame-src is not written and frames fall back to `default-src 'self'`.
 */
export function buildCsp(nonce: string, options: { dev?: boolean; turnstile?: boolean } = {}): string {
  const dev = options.dev ?? process.env.NODE_ENV !== "production";
  const turnstile = options.turnstile ?? false;
  const host = turnstile ? ` ${TURNSTILE_ORIGIN}` : "";
  const directives = [
    "default-src 'self'",
    // React in development needs eval to rebuild stack traces, never in production
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // No inline event handler attribute (onclick and the like) exists in the app, so none is allowed. It does not cover javascript: URLs
    "script-src-attr 'none'",
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' blob: data:",
    "font-src 'self'",
    ...(turnstile ? [`frame-src ${TURNSTILE_ORIGIN}`] : []),
    // The browser only talks to this site, session and data calls go through the server
    `connect-src 'self'${host}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    `report-uri ${CSP_REPORT_PATH}`,
  ];
  if (!dev) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}
