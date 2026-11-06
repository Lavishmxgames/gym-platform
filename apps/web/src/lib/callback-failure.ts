/** What the login page can say about a link that failed. None of them depends on an email or on an account. */
export const CALLBACK_FAILURES = ["callback", "callback_browser", "callback_expired", "callback_unavailable"] as const;
export type CallbackFailure = (typeof CALLBACK_FAILURES)[number];

/** The value of `?error=` comes from the address, so only the known ones are believed. */
export function parseCallbackFailure(value: unknown): CallbackFailure | null {
  return CALLBACK_FAILURES.find((failure) => failure === value) ?? null;
}

type Failure = { status?: unknown; code?: unknown };

/**
 * Tells why a link failed, only from what Supabase says about the link. The same link gives the same answer for
 * everybody, the message never mentions an email or an account.
 *  * the verifier cookie is missing or does not match: the link was opened in another browser
 *  * the code is gone or too old: the link was already used (also by a mail scanner) or it expired
 *  * Supabase did not answer: not the fault of the link
 *  * anything else, or no code at all: the link is not valid
 */
export function classifyCallbackFailure(error: Failure | null | undefined): CallbackFailure {
  const code = typeof error?.code === "string" ? error.code : "";
  if (code === "pkce_code_verifier_not_found" || code === "bad_code_verifier") return "callback_browser";
  if (code === "otp_expired" || code === "flow_state_expired" || code === "flow_state_not_found") return "callback_expired";
  const status = error?.status;
  if (typeof status === "number" && (status === 0 || status >= 500)) return "callback_unavailable";
  return "callback";
}
