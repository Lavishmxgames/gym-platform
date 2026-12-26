/* global fetch, process, Buffer, console */
// Gate B1 of the second factor (issue 130, ADR 0041, docs/mfa.md). Run it by hand on gym-QAE with ONE synthetic account that already has a
// verified TOTP factor. It signs in with the password only (aal1) and tries to add and verify a NEW factor with the Auth API directly, the way
// anyone with the password and the public key could, without our app. It prints one result line with a status and an error code. It never
// prints a secret, a token, a key, a password or an email, and it creates nothing in the repository.
//   PASS (exit 0): Supabase answered 401 or 403 with the code insufficient_aal, the refusal for the assurance level. B1 is closed
//   FAIL (exit 1): Supabase verified a new factor from an aal1 session. Do NOT apply migration 0051, the design must change first
//   PRECONDITION (exit 2): the variables, the account or the session were not right. Nothing was tested
//   INCONCLUSIVE (exit 3): anything else (a rate limit, an outage, a repeated name, a wrong code). It proves nothing. Rerun or investigate, never read it as PASS
// Variables (names only): MFA_CHECK_URL (https://<gym-QAE ref>.supabase.co), MFA_CHECK_ANON_KEY (the publishable key or the anon JWT),
// MFA_CHECK_EMAIL (e2e-...@example.test), MFA_CHECK_PASSWORD. A key that starts with sb_secret_ or is a JWT with the role service_role is refused.
// The code maker is tested with the vectors of RFC 6238 (src/mfa-gate.test.ts), so a refusal cannot come from our own wrong code.
// Run: node packages/db/scripts/mfa-aal1-check.mjs
import { ASSURANCE_CODE, isPrivilegedKey, judge, totp, usableSecret } from "./mfa-gate.mjs";
import { E2E_EMAIL_DOMAIN, E2E_EMAIL_PREFIX, QAE_REF } from "./qae-only.mjs";

const { MFA_CHECK_URL: base, MFA_CHECK_ANON_KEY: key, MFA_CHECK_EMAIL: email, MFA_CHECK_PASSWORD: password } = process.env;
const out = (line) => console.log(line);
const finish = (line, code) => {
  out(line);
  process.exit(code);
};
const seen = (step, r) => `${step} status ${r.status}, code ${r.code}`;

if (base !== `https://${QAE_REF}.supabase.co` || !key || isPrivilegedKey(key) || !password || !String(email).startsWith(E2E_EMAIL_PREFIX) || !String(email).endsWith(`@${E2E_EMAIL_DOMAIN}`)) {
  finish("PRECONDITION: set the four variables for gym-QAE with a public key and a synthetic e2e account. Nothing was called", 2);
}

/** One call to the Auth API. A call that cannot be made answers status 0 and a fixed code, never a stack */
async function call(path, body, token, method = "POST") {
  try {
    const response = await fetch(`${base}/auth/v1${path}`, {
      method,
      headers: { apikey: key, "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = await response.json().catch(() => ({}));
    return { status: response.status, json, code: typeof json.error_code === "string" ? json.error_code : typeof json.code === "string" ? json.code : "none" };
  } catch {
    return { status: 0, json: {}, code: "network_error" };
  }
}

const signIn = await call("/token?grant_type=password", { email, password });
if (signIn.status !== 200 || typeof signIn.json.access_token !== "string") finish(`PRECONDITION: the password sign in did not work (${seen("sign in", signIn)})`, 2);
const token = signIn.json.access_token;
let aal = "unknown";
try {
  aal = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")).aal;
} catch {
  // left unknown, reported below
}
const verified = (signIn.json.user?.factors ?? []).filter((f) => f.factor_type === "totp" && f.status === "verified").length;
if (aal !== "aal1" || verified < 1) finish(`PRECONDITION: the account must have a verified TOTP factor and the session must be aal1 (aal ${aal}, verified factors ${verified})`, 2);

/** Removes the factor this script made and says how it went */
async function cleanUp(factorId, withToken) {
  const result = await call(`/factors/${factorId}`, null, withToken, "DELETE");
  out(result.status >= 200 && result.status < 300 ? "cleanup: ok" : `cleanup: FAILED (status ${result.status}, code ${result.code}). Remove the factor named gate-b1-* in Authentication, Users`);
}

const enroll = await call("/factors", { factor_type: "totp", friendly_name: `gate-b1-${Date.now().toString(36)}` }, token);
const enrolled = judge("enroll", enroll.status, enroll.code);
if (enrolled === "PASS") finish(`PASS: enroll refused for the assurance level at aal1 (${seen("enroll", enroll)}, expected code ${ASSURANCE_CODE})`, 0);
if (enrolled !== "CONTINUE") finish(`INCONCLUSIVE: the enroll answer is not the refusal for the assurance level (${seen("enroll", enroll)}). Rerun or investigate`, 3);

const factorId = typeof enroll.json.id === "string" ? enroll.json.id : null;
// The positive control: the factor must come with a secret that can make a code, or a refusal below could be about our own wrong code
if (!factorId || !usableSecret(enroll.json.totp?.secret)) {
  if (factorId) await cleanUp(factorId, token);
  finish("INCONCLUSIVE: the enroll worked but gave no usable secret, so no code could be made. Investigate", 3);
}

const challenge = await call(`/factors/${factorId}/challenge`, {}, token);
const challenged = judge("challenge", challenge.status, challenge.code);
let verify = { status: 0, json: {}, code: "none" };
let result;
if (challenged === "PASS") result = `PASS: challenge refused for the assurance level at aal1 (${seen("challenge", challenge)}, expected code ${ASSURANCE_CODE})`;
else if (challenged !== "CONTINUE" || typeof challenge.json.id !== "string") result = `INCONCLUSIVE: the challenge answer is not the refusal for the assurance level (${seen("challenge", challenge)}). Rerun or investigate`;
else {
  verify = await call(`/factors/${factorId}/verify`, { challenge_id: challenge.json.id, code: totp(enroll.json.totp.secret) }, token);
  const verdict = judge("verify", verify.status, verify.code);
  result =
    verdict === "FAIL"
      ? "FAIL: a new factor was verified from an aal1 session. Do not apply migration 0051"
      : verdict === "PASS"
        ? `PASS: verify refused for the assurance level at aal1 (${seen("verify", verify)}, expected code ${ASSURANCE_CODE})`
        : `INCONCLUSIVE: the verify answer is not the refusal for the assurance level (${seen("verify", verify)}). A wrong code counts here too. Rerun or investigate`;
}
// Clean up whatever happened. If the verify worked, the new token belongs to the new factor session
await cleanUp(factorId, verify.status === 200 && typeof verify.json.access_token === "string" ? verify.json.access_token : token);
finish(result, result.startsWith("PASS") ? 0 : result.startsWith("FAIL") ? 1 : 3);
