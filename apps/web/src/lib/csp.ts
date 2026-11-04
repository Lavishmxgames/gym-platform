/**
 * Content Security Policy with a nonce per request, see ADR 0008.
 *
 * The policy starts in report only mode. Set CSP_ENFORCE=true to block instead of only report.
 * `strict-dynamic` lets the scripts that carry the nonce load the Next.js chunks, so no host list is needed.
 */

export const CSP_REPORT_PATH = "/api/csp-report";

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

export function buildCsp(nonce: string, options: { dev?: boolean } = {}): string {
  const dev = options.dev ?? process.env.NODE_ENV !== "production";
  const directives = [
    "default-src 'self'",
    // React in development needs eval to rebuild stack traces, never in production
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' blob: data:",
    "font-src 'self'",
    // The browser only talks to this site, session and data calls go through the server
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    `report-uri ${CSP_REPORT_PATH}`,
  ];
  if (!dev) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}
