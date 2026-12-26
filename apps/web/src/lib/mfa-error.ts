// What a failed call to the second factor of Supabase Auth means for the person. Fixed codes, never the text of the error: it can carry
// a factor id or a detail that is nobody's business.

type AuthFailure = { status?: number | undefined; code?: string | undefined };

export type MfaFailure = "invalid_code" | "rate_limited" | "unavailable";

/** Too many requests, a wrong code and an outage are different things. A missing status means the request never reached Supabase */
export function classifyMfaFailure(error: AuthFailure): MfaFailure {
  if (error.status === 429) return "rate_limited";
  if (!error.status || error.status >= 500) return "unavailable";
  // A wrong, expired or already used code: Supabase answers 400 or 422 for all of them
  if (error.status === 400 || error.status === 422) return "invalid_code";
  return "unavailable";
}
