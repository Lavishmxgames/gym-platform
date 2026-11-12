import { attemptGateSchema, CURRENT_PASSWORD_ACTION } from "@gym/shared";
import { captchaRefusalAnswer, type CaptchaOptions } from "@/lib/captcha";

type Failure = { status?: number | undefined; code?: string | undefined };

type SignInClient = {
  auth: {
    signInWithPassword(credentials: { email: string; password: string; options?: CaptchaOptions }): PromiseLike<{ error: Failure | null }>;
  };
};

type ProofClient = SignInClient & {
  rpc(
    fn: "begin_password_attempt",
    args: { p_action: string },
  ): PromiseLike<{ data: unknown; error: unknown }>;
};

export type ProofResult =
  | { ok: true }
  | { ok: false; reason: "wrong_password" | "rate_limited" | "unavailable" | "save_failed" | "captcha_failed" }
  | { ok: false; reason: "locked"; retryMinutes: number };

/**
 * Checks the current password of the signed in person, with a counter in the database in front of it. The attempt is
 * counted BEFORE the password is tried (migration 0019), so attempts sent at once cannot all pass, and nothing
 * resets it: right passwords count too. Any failure of the counter closes the door: no counter, no check.
 * The counter covers what goes through the app, see docs/auth.md for what it cannot stop.
 */
export async function verifyCurrentPassword(
  supabase: ProofClient,
  email: string,
  password: string,
  /** The client that does the sign in. By default the same one, whose session then becomes the current one. Pass a client
   * that keeps nothing to prove the password without replacing the session of the person */
  signInWith: SignInClient = supabase,
  /**
   * The token of the CAPTCHA when it is on. Supabase protects every password sign in, this one included: without a token
   * it refuses the proof as soon as the CAPTCHA is enabled in the dashboard. A token works once, so each proof needs its own.
   */
  captcha: CaptchaOptions = {},
): Promise<ProofResult> {
  let gate;
  try {
    const answer = await supabase.rpc("begin_password_attempt", { p_action: CURRENT_PASSWORD_ACTION });
    gate = answer.error ? null : attemptGateSchema.safeParse(answer.data);
  } catch {
    gate = null;
  }
  if (!gate?.success) return { ok: false, reason: "unavailable" };
  const [attempt] = gate.data;
  if (!attempt?.allowed) return { ok: false, reason: "locked", retryMinutes: Math.max(1, Math.ceil((attempt?.retry_after_seconds ?? 0) / 60)) };

  let proof;
  try {
    proof = await signInWith.auth.signInWithPassword({ email, password, ...(captcha.captchaToken ? { options: captcha } : {}) });
  } catch {
    return { ok: false, reason: "unavailable" };
  }
  if (proof.error) {
    if (proof.error.status === 429) return { ok: false, reason: "rate_limited" };
    // A network failure comes with status 0 or with none, both mean the request did not get an answer
    if (!proof.error.status || proof.error.status >= 500) return { ok: false, reason: "unavailable" };
    if (proof.error.code === "captcha_failed") return { ok: false, reason: captchaRefusalAnswer() };
    return { ok: false, reason: proof.error.code === "invalid_credentials" ? "wrong_password" : "save_failed" };
  }

  return { ok: true };
}
