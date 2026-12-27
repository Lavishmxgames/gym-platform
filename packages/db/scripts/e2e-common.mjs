/* global process, console */
// Shared by e2e-seed.mjs and e2e-cleanup.mjs (issue 56, docs/e2e.md). Never prints a URL, a key or a password.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { checkQaeDatabaseUrl, checkQaeOptions, E2E_MARKER_KEY, isE2eEmail, planAccountDeletion } from "./qae-only.mjs";
import { supabaseTls } from "./tls.mjs";

const here = import.meta.dirname;
// QAE_ENV_FILE points to the file from another checkout or worktree, where the git-ignored file is not copied
export const ENV_QAE_FILE = process.env.QAE_ENV_FILE ?? join(here, "..", ".env.qae.local");
export const ENV_E2E_FILE = join(here, "..", "..", "..", "apps", "web", ".env.e2e.local");
export const PRIVACY_FILE = join(here, "..", "..", "shared", "src", "privacy.ts");

/** The four synthetic accounts (the desktop and the 320 px mobile run each have their own data, and one of each has no consent). The addresses are fixed, the passwords are random on every seed */
export const ACCOUNTS = {
  desktop: { email: "e2e-main@example.test", emailVar: "E2E_USER_EMAIL", passwordVar: "E2E_USER_PASSWORD", consent: true },
  mobile: { email: "e2e-mobile@example.test", emailVar: "E2E_MOBILE_USER_EMAIL", passwordVar: "E2E_MOBILE_USER_PASSWORD", consent: true },
  desktopNoConsent: { email: "e2e-noconsent@example.test", emailVar: "E2E_NOCONSENT_EMAIL", passwordVar: "E2E_NOCONSENT_PASSWORD", consent: false },
  mobileNoConsent: { email: "e2e-mobile-noconsent@example.test", emailVar: "E2E_MOBILE_NOCONSENT_EMAIL", passwordVar: "E2E_MOBILE_NOCONSENT_PASSWORD", consent: false },
};
export const ACCOUNT_VARS = Object.values(ACCOUNTS).flatMap((a) => [a.emailVar, a.passwordVar]);

export function fail(message) {
  console.error(`e2e: ${message}`);
  process.exit(2);
}

/** Reads DATABASE_URL from the environment (CI) or from packages/db/.env.qae.local, checks it is QAE and returns a connected client */
export function connectQae() {
  if (!process.env.DATABASE_URL && existsSync(ENV_QAE_FILE)) process.loadEnvFile(ENV_QAE_FILE);
  const url = process.env.DATABASE_URL;
  if (!url) fail("DATABASE_URL is not set and packages/db/.env.qae.local was not found. It must point to gym-QAE");
  const text = checkQaeDatabaseUrl(url);
  if (!text.ok) fail(`refusing to run, ${text.reason}`);
  const sql = postgres(url, { max: 1, connect_timeout: 15, ssl: supabaseTls(), onnotice: () => {} });
  const parsed = checkQaeOptions(sql.options);
  if (!parsed.ok) fail(`refusing to run, ${parsed.reason}`);
  return sql;
}

export function privacyNoticeVersion() {
  const match = /PRIVACY_NOTICE_VERSION\s*=\s*"([^"]+)"/.exec(readFileSync(PRIVACY_FILE, "utf8"));
  if (!match) fail("PRIVACY_NOTICE_VERSION was not found in packages/shared/src/privacy.ts");
  return match[1];
}

/**
 * Deletes the synthetic accounts and, through the cascade, everything they own. An account is deleted only when it has one of OUR addresses
 * AND the marker e2e_synthetic in raw_app_meta_data. With abortOnUnmarked (the seed) an account with one of our addresses but no marker stops
 * everything with exit code 2 before anything is deleted. Without it (the cleanup) such an account is skipped and counted.
 * Returns { removed, skipped }.
 */
export async function deleteAccounts(sql, { abortOnUnmarked }) {
  const emails = Object.values(ACCOUNTS).map((a) => a.email);
  if (!emails.every(isE2eEmail)) fail("an account address is not a synthetic one");
  const rows = await sql`
    SELECT id, email, COALESCE(raw_app_meta_data ->> ${E2E_MARKER_KEY}, '') = 'true' AS marked
    FROM auth.users WHERE email IN ${sql(emails)}`;
  const plan = planAccountDeletion(rows, emails);
  if (plan.unmarked > 0 && abortOnUnmarked) {
    fail(`refusing to run, ${plan.unmarked} account(s) with a synthetic address exist WITHOUT the e2e_synthetic marker. They are not ours, nothing was deleted`);
  }
  let removed = 0;
  if (plan.ids.length > 0) {
    const done = await sql`DELETE FROM auth.users WHERE id IN ${sql(plan.ids)} AND raw_app_meta_data ->> ${E2E_MARKER_KEY} = 'true' RETURNING id`;
    removed = done.length;
  }
  return { removed, skipped: plan.unmarked };
}

/** Rewrites the account lines of the git-ignored env file and keeps every other line. Values: undefined removes the line */
export function updateEnvFile(values) {
  const lines = existsSync(ENV_E2E_FILE) ? readFileSync(ENV_E2E_FILE, "utf8").split(/\r?\n/) : [];
  const kept = lines.filter((line) => !Object.keys(values).some((name) => line.startsWith(`${name}=`)));
  while (kept.length > 0 && kept[kept.length - 1] === "") kept.pop();
  for (const [name, value] of Object.entries(values)) if (value !== undefined) kept.push(`${name}=${value}`);
  writeFileSync(ENV_E2E_FILE, `${kept.join("\n")}\n`, { mode: 0o600 });
}
