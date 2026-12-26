import { type AuthThrottleAction, attemptGateSchema, authThrottleSecretSchema } from "@gym/shared";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";

/**
 * Limits of failed sign ins and recovery requests per account and per address, kept in the database before a person has a
 * session (migration 0049, ADR 0044). The database holds only keyed hashes: this file makes them with a secret of the
 * server, so the table never has an email or an address and a caller of the API who lacks the secret cannot lock another
 * person out. Nothing here is logged, and the answer of the limit is the same for an email that has an account and one that has not.
 */

type ThrottleEnv = { AUTH_THROTTLE_SECRET?: string | undefined };

/** Read by name so the checks of what may reach the browser can see it. Never a NEXT_PUBLIC_ variable. */
function readEnv(): ThrottleEnv {
  return { AUTH_THROTTLE_SECRET: process.env.AUTH_THROTTLE_SECRET };
}

/**
 * The secret, or null when there is none that may be used: unset, empty or shorter than 32 characters. There is no default
 * and no development value, in any environment, so nothing can pass with a secret that everybody knows. The caller fails
 * closed: no counter, no attempt. Local work and the tests set their own value.
 */
export function throttleSecret(env: ThrottleEnv = readEnv()): string | null {
  const parsed = authThrottleSecretSchema.safeParse(env.AUTH_THROTTLE_SECRET);
  return parsed.success ? parsed.data : null;
}

/**
 * The address of the person, from the headers that Vercel sets itself. Vercel overwrites what a client sent in them, so
 * they cannot be forged on Vercel. `x-forwarded-for` is not read: it can carry a list that the client may extend. If the
 * app moves away from Vercel, review this function, as with `trustedOrigin` (docs/auth.md). Not an address: no limit per address.
 */
export function clientAddress(headers: Headers): string | null {
  const value = (headers.get("x-real-ip") ?? headers.get("x-vercel-forwarded-for"))?.split(",")[0]?.trim();
  return value && isIP(value) !== 0 ? value : null;
}

const hmac = (secret: string, scope: string, value: string) => createHmac("sha256", secret).update(`${scope}\n${value}`).digest("hex");

/** Keys for one attempt: the email is lower cased and trimmed, so `A@x.com` and `a@x.com` are one account. */
export function throttleKeys(secret: string, email: string, address: string | null): { account: string; client: string | null } {
  return { account: hmac(secret, "account", email.trim().toLowerCase()), client: address ? hmac(secret, "client", address.toLowerCase()) : null };
}

type Rpc = {
  rpc(fn: "check_auth_throttle", args: { p_action: string; p_account_key: string; p_client_key: string | null }): PromiseLike<{ data: unknown; error: unknown }>;
  rpc(fn: "record_auth_failure", args: { p_action: string; p_account_key: string; p_client_key: string | null }): PromiseLike<{ data: unknown; error: unknown }>;
};

export type Throttle =
  | { ok: true; /** Counts one failure for the account and the address. Best effort: a failure here never changes the answer. */ record: () => Promise<void> }
  | { ok: false; reason: "rate_limited" | "unavailable" };

/**
 * Asks the database whether this attempt may go on. Any failure of the counter closes the door ("unavailable"), the same
 * rule as the counter of password checks: no counter, no attempt. A refusal is "rate_limited" for every email alike.
 */
export async function beginThrottle(
  supabase: Rpc,
  action: AuthThrottleAction,
  email: string,
  requestHeaders: Headers,
  env: ThrottleEnv = readEnv(),
): Promise<Throttle> {
  const secret = throttleSecret(env);
  if (!secret) return { ok: false, reason: "unavailable" };
  const keys = throttleKeys(secret, email, clientAddress(requestHeaders));
  const args = { p_action: action, p_account_key: keys.account, p_client_key: keys.client };

  let gate;
  try {
    const answer = await supabase.rpc("check_auth_throttle", args);
    gate = answer.error ? null : attemptGateSchema.safeParse(answer.data);
  } catch {
    gate = null;
  }
  if (!gate?.success) return { ok: false, reason: "unavailable" };
  if (!gate.data[0]?.allowed) return { ok: false, reason: "rate_limited" };

  return {
    ok: true,
    record: async () => {
      try {
        await supabase.rpc("record_auth_failure", args);
      } catch {
        // Not counting one failure is better than failing the request the person already made
      }
    },
  };
}
