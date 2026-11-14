/* global URL */
// The guard of the end to end seed and cleanup scripts (issue 56, docs/e2e.md). They create and delete users, so they may only talk to the
// gym-QAE project. The reference is the one of the Supabase pooler user name (postgres.<ref>) or of the direct host (db.<ref>.supabase.co).
// Any query string or fragment is refused, they can change where the driver connects after the check (see local-only.mjs), and the dev
// project is named so a mistake fails loudly. Production has another reference, so it is refused by not being the QAE one.
export const QAE_REF = "yhfhjhozonrofpcjyzqn";
export const DEV_REF = "xpaontsjxzwanacezqhl";

/** Checks the text of a postgres URL. Returns { ok: true } or { ok: false, reason } and never throws. The reason never holds the URL */
export function checkQaeDatabaseUrl(text) {
  const raw = String(text ?? "");
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "the database URL cannot be parsed" };
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") return { ok: false, reason: "the database URL is not a postgres:// URL" };
  if (raw.includes("?") || url.search !== "" || url.hash !== "") return { ok: false, reason: "the database URL has a query string or a fragment, which is refused" };
  if (raw.includes(DEV_REF)) return { ok: false, reason: "the database URL names the gym-dev project, which is never used for end to end tests" };
  const user = decodeURIComponent(url.username);
  const poolerQae = url.hostname.endsWith(".pooler.supabase.com") && user === `postgres.${QAE_REF}`;
  const directQae = url.hostname === `db.${QAE_REF}.supabase.co` && user === "postgres";
  if (!poolerQae && !directQae) return { ok: false, reason: "the database URL does not point to the gym-QAE project" };
  return { ok: true };
}

/** Checks what the driver parsed (postgres.js keeps user and host in sql.options). Call it before the first query */
export function checkQaeOptions(options) {
  const hosts = [].concat(options?.host ?? []).map(String);
  const user = String(options?.user ?? "");
  const poolerQae = hosts.length > 0 && hosts.every((h) => h.endsWith(".pooler.supabase.com")) && user === `postgres.${QAE_REF}`;
  const directQae = hosts.length === 1 && hosts[0] === `db.${QAE_REF}.supabase.co` && user === "postgres";
  if (!poolerQae && !directQae) return { ok: false, reason: "the driver would not connect to the gym-QAE project" };
  return { ok: true };
}

/** Test accounts are synthetic: this domain is reserved (RFC 2606) and never delivers mail, and the prefix marks them as ours */
export const E2E_EMAIL_DOMAIN = "example.test";
export const E2E_EMAIL_PREFIX = "e2e-";
export function isE2eEmail(email) {
  return typeof email === "string" && /^e2e-[a-z0-9-]{1,40}@example\.test$/.test(email);
}

/** The marker every synthetic account carries in raw_app_meta_data. A delete needs the marker AND the address, never the address alone */
export const E2E_MARKER_KEY = "e2e_synthetic";

/**
 * Decides what a seed or a cleanup may delete. rows are the accounts that have one of the synthetic addresses: { id, email, marked }.
 * An account with a synthetic address and WITHOUT the marker is never ours: it is counted as skipped and the seed must abort.
 */
export function planAccountDeletion(rows, allowedEmails) {
  const allowed = new Set(allowedEmails);
  const ours = [];
  let unmarked = 0;
  let foreign = 0;
  for (const row of rows) {
    if (!allowed.has(row.email) || !isE2eEmail(row.email)) foreign += 1;
    else if (row.marked !== true) unmarked += 1;
    else ours.push(row.id);
  }
  return { ids: ours, unmarked, foreign, abort: unmarked > 0 || foreign > 0 };
}
