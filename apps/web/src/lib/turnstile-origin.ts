// Apart from csp.ts so that a client component can load it without the rest of the server policy

/** The only third party host the policy can ever name, see ADR 0020. */
export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
