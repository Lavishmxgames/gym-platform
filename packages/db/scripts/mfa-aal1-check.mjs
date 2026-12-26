/* global fetch, process, Buffer, console */
// Gate B1 of the second factor (issue 130, ADR 0041, docs/mfa.md). Run it by hand on gym-QAE with ONE synthetic account that already has a
// verified TOTP factor. It signs in with the password only (aal1) and tries to add and verify a NEW factor with the Auth API directly, the way
// anyone with the password and the public key could, without our app. It prints only PASS, FAIL or PRECONDITION with an error code. It never
// prints a secret, a token, a key, a password or an email, and it creates nothing in the repository.
//   PASS: Supabase refused the enroll or the verify at aal1. B1 is closed for this project and plan.
//   FAIL: Supabase accepted a new verified factor from an aal1 session. Do NOT apply migration 0051. The design must change first.
// Variables (names only): MFA_CHECK_URL (https://<gym-QAE ref>.supabase.co), MFA_CHECK_ANON_KEY (the publishable key), MFA_CHECK_EMAIL
// (e2e-...@example.test), MFA_CHECK_PASSWORD. Run: node packages/db/scripts/mfa-aal1-check.mjs
import { createHmac } from "node:crypto";
import { E2E_EMAIL_DOMAIN, E2E_EMAIL_PREFIX, QAE_REF } from "./qae-only.mjs";

const { MFA_CHECK_URL: base, MFA_CHECK_ANON_KEY: key, MFA_CHECK_EMAIL: email, MFA_CHECK_PASSWORD: password } = process.env;
const out = (line) => console.log(line);

if (base !== `https://${QAE_REF}.supabase.co` || !key || key.startsWith("sb_secret_") || !password || !String(email).startsWith(E2E_EMAIL_PREFIX) || !String(email).endsWith(`@${E2E_EMAIL_DOMAIN}`)) {
  out("PRECONDITION: set the four variables for gym-QAE and a synthetic e2e account. Nothing was called");
  process.exit(2);
}

async function call(path, body, token, method = "POST") {
  const response = await fetch(`${base}/auth/v1${path}`, {
    method,
    headers: { apikey: key, "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await response.json().catch(() => ({}));
  return { status: response.status, json, code: typeof json.error_code === "string" ? json.error_code : typeof json.code === "string" ? json.code : "none" };
}

function base32(text) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of text.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
function totp(secret) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const mac = createHmac("sha1", base32(secret)).update(counter).digest();
  const offset = mac[19] & 15;
  return String(((mac.readUInt32BE(offset) & 0x7fffffff) % 1000000)).padStart(6, "0");
}

const signIn = await call("/token?grant_type=password", { email, password });
if (signIn.status !== 200 || typeof signIn.json.access_token !== "string") {
  out(`PRECONDITION: the password sign in did not work (status ${signIn.status}, code ${signIn.code})`);
  process.exit(2);
}
const token = signIn.json.access_token;
const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
const verified = (signIn.json.user?.factors ?? []).filter((f) => f.factor_type === "totp" && f.status === "verified").length;
if (claims.aal !== "aal1" || verified < 1) {
  out(`PRECONDITION: the account must have a verified TOTP factor and the session must be aal1 (aal ${claims.aal}, verified factors ${verified})`);
  process.exit(2);
}

const enroll = await call("/factors", { factor_type: "totp", friendly_name: `gate-b1-${Date.now().toString(36)}` }, token);
if (enroll.status >= 400) {
  out(`PASS: enroll refused at aal1 (status ${enroll.status}, code ${enroll.code})`);
  process.exit(0);
}
const factorId = enroll.json.id;
const challenge = await call(`/factors/${factorId}/challenge`, {}, token);
let verify = { status: 0, code: "none" };
if (challenge.status < 400) verify = await call(`/factors/${factorId}/verify`, { challenge_id: challenge.json.id, code: totp(enroll.json.totp.secret) }, token);
// Clean up the factor this script made, whatever happened
await call(`/factors/${factorId}`, null, verify.status === 200 && typeof verify.json.access_token === "string" ? verify.json.access_token : token, "DELETE");

if (verify.status === 200) {
  out("FAIL: a new factor was verified from an aal1 session. Do not apply migration 0051");
  process.exit(1);
}
out(`PASS: enroll was allowed but the challenge or verify was refused at aal1 (challenge status ${challenge.status}, verify status ${verify.status}, code ${verify.code})`);
process.exit(0);
