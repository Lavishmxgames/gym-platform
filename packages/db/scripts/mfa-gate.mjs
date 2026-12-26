/* global Buffer */
// The helpers of the gate B1 script (scripts/mfa-aal1-check.mjs, docs/mfa.md). Kept apart so a test can pin them with the RFC 6238 vectors:
// a refusal at aal1 must never be caused by a wrong code that our own helper made.
import { createHmac } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Base32 (RFC 4648, no padding needed) to bytes. A character outside the alphabet throws, so a bad secret is never turned into a wrong code */
export function base32(text) {
  let bits = "";
  for (const c of String(text).replace(/=+$/, "").toUpperCase()) {
    const index = ALPHABET.indexOf(c);
    if (index === -1) throw new Error("not base32");
    bits += index.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** The TOTP of RFC 6238. `key` is bytes. SHA-1, 30 seconds and 6 digits are what Supabase uses */
export function totpFromKey(key, nowMs, { algorithm = "sha1", digits = 6, step = 30 } = {}) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(nowMs / 1000 / step)));
  const mac = createHmac(algorithm, key).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits).padStart(digits, "0");
}

export const totp = (secret, nowMs = Date.now()) => totpFromKey(base32(secret), nowMs);

/** A secret that can make a code: base32, at least 16 characters */
export const usableSecret = (secret) => typeof secret === "string" && /^[A-Za-z2-7]{16,}=*$/.test(secret);

/** The one error code that Supabase Auth answers when the assurance level is too low */
export const ASSURANCE_CODE = "insufficient_aal";

/** An explicit refusal for the assurance level, and nothing else: status 401 or 403 with the code. A rate limit, an outage or a wrong code is not one */
export const isAssuranceRefusal = (status, code) => (status === 401 || status === 403) && code === ASSURANCE_CODE;

/** The role of a key that is a JWT (the legacy keys). Anything that is not a JWT gives null */
export function jwtRole(key) {
  try {
    const payload = JSON.parse(Buffer.from(String(key).split(".")[1] ?? "", "base64url").toString("utf8"));
    return typeof payload.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

/** The key is refused when it is a new style secret key or a legacy JWT whose role is service_role */
export const isPrivilegedKey = (key) => String(key).startsWith("sb_secret_") || jwtRole(key) === "service_role";

/**
 * What a step answered, for the gate. PASS only for the refusal for assurance level (or for an enroll that was refused that way).
 * `verified` is a verify that worked: FAIL. Anything else that is not a success is INCONCLUSIVE, never PASS.
 */
export function judge(step, status, code) {
  if (isAssuranceRefusal(status, code)) return "PASS";
  if (step === "verify" && status === 200) return "FAIL";
  if (status >= 200 && status < 300) return "CONTINUE";
  return "INCONCLUSIVE";
}
