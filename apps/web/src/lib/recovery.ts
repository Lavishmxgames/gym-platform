import { isRecoveryAmr } from "@gym/shared";

type Claims = { sub?: unknown; amr?: unknown };

type ClaimsClient = {
  auth: { getClaims(): PromiseLike<{ data: { claims: Claims } | null; error: unknown }> };
};

/**
 * Whether the session was opened by the link of a password reset. Only call it after `getUser()` confirmed the person
 * with Supabase, and pass that person: the claims must belong to the same user, and they are read from the access token,
 * which getClaims() verifies, never from anything the browser sends in the form or the address.
 * It fails closed. Any doubt (no claims, another user, an unexpected shape, an old entry) is a normal session, which
 * has to give the current password.
 */
export async function isRecoverySession(supabase: ClaimsClient, user: { id: string }): Promise<boolean> {
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (error || !data || data.claims.sub !== user.id) return false;
    return isRecoveryAmr(data.claims.amr, Math.floor(Date.now() / 1000));
  } catch {
    return false;
  }
}
