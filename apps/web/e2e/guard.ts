// The hard guard of the end to end suite (issue 56, docs/e2e.md). The suite signs in, writes and deletes data, so it may only run against the
// gym-QAE Supabase project. This file is pure on purpose (it takes the environment as an argument) so a unit test proves it refuses the rest.
// The reasons name the variables and never print a value.

export const QAE_REF = "yhfhjhozonrofpcjyzqn";
export const QAE_HOST = `${QAE_REF}.supabase.co`;
/** gym-dev, the database of the published app. Named only so a mix up fails with a clear reason */
export const DEV_REF = "xpaontsjxzwanacezqhl";

export type Credentials = { email: string; password: string };
export const ACCOUNT_NAMES = ["desktop", "mobile", "desktopNoConsent", "mobileNoConsent"] as const;
export type AccountName = (typeof ACCOUNT_NAMES)[number];

/** The variable names of each account. The seed script (packages/db/scripts/e2e-common.mjs) writes the same names */
export const ACCOUNT_VARS: Record<AccountName, { email: string; password: string }> = {
  desktop: { email: "E2E_USER_EMAIL", password: "E2E_USER_PASSWORD" },
  mobile: { email: "E2E_MOBILE_USER_EMAIL", password: "E2E_MOBILE_USER_PASSWORD" },
  desktopNoConsent: { email: "E2E_NOCONSENT_EMAIL", password: "E2E_NOCONSENT_PASSWORD" },
  mobileNoConsent: { email: "E2E_MOBILE_NOCONSENT_EMAIL", password: "E2E_MOBILE_NOCONSENT_PASSWORD" },
};

export type E2eConfig = {
  supabaseUrl: string;
  publishableKey: string;
  accounts: Record<AccountName, Credentials>;
};

type Check = { ok: true } | { ok: false; reason: string };

/** Only https://<QAE ref>.supabase.co, nothing else: no other host, no port, no path, no credentials in the URL */
export function checkQaeUrl(input: string | undefined): Check {
  const text = input?.trim();
  if (!text) return { ok: false, reason: "E2E_SUPABASE_URL is not set" };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, reason: "E2E_SUPABASE_URL cannot be parsed" };
  }
  if (text.includes(DEV_REF)) return { ok: false, reason: "E2E_SUPABASE_URL names the gym-dev project, which is never used for end to end tests" };
  const clean =
    url.protocol === "https:" &&
    url.hostname === QAE_HOST &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    url.pathname === "/" &&
    url.search === "" &&
    url.hash === "";
  if (!clean) return { ok: false, reason: `E2E_SUPABASE_URL must be exactly https://${QAE_HOST}, the gym-QAE project` };
  return { ok: true };
}

/** The browser key must be a PUBLIC one: the new publishable format, or the legacy anon JWT. A secret or service role key is refused */
export function checkPublishableKey(key: string | undefined): Check {
  if (!key) return { ok: false, reason: "E2E_SUPABASE_PUBLISHABLE_KEY is not set" };
  if (key.startsWith("sb_publishable_")) return { ok: true };
  if (key.startsWith("sb_secret_")) return { ok: false, reason: "E2E_SUPABASE_PUBLISHABLE_KEY holds a secret key, use the publishable key" };
  const parts = key.split(".");
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1] ?? "", "base64url").toString("utf8")) as { role?: unknown; ref?: unknown };
      if (payload.role !== "anon") return { ok: false, reason: "E2E_SUPABASE_PUBLISHABLE_KEY is a JWT that is not the anon role, use the publishable key" };
      if (payload.ref !== QAE_REF) return { ok: false, reason: "E2E_SUPABASE_PUBLISHABLE_KEY is a legacy key of another project than gym-QAE" };
      return { ok: true };
    } catch {
      return { ok: false, reason: "E2E_SUPABASE_PUBLISHABLE_KEY cannot be read" };
    }
  }
  return { ok: false, reason: "E2E_SUPABASE_PUBLISHABLE_KEY is not a publishable key" };
}

/** The test accounts are synthetic: the reserved example.test domain and the e2e- prefix, like the seed script makes them */
export function isSyntheticEmail(email: string): boolean {
  return /^e2e-[a-z0-9-]{1,40}@example\.test$/.test(email);
}

/** Reads and checks the whole configuration. Throws one Error that lists the names of what is missing or refused, never a value */
export function loadE2eConfig(env: Record<string, string | undefined>): E2eConfig {
  const problems: string[] = [];

  const url = checkQaeUrl(env.E2E_SUPABASE_URL);
  if (!url.ok) problems.push(url.reason);
  const key = checkPublishableKey(env.E2E_SUPABASE_PUBLISHABLE_KEY);
  if (!key.ok) problems.push(key.reason);

  const accounts = {} as Record<AccountName, Credentials>;
  for (const name of ACCOUNT_NAMES) {
    const vars = ACCOUNT_VARS[name];
    const email = env[vars.email];
    const password = env[vars.password];
    if (!email) problems.push(`${vars.email} is not set`);
    else if (!isSyntheticEmail(email)) problems.push(`${vars.email} is not a synthetic e2e-...@example.test address`);
    if (!password) problems.push(`${vars.password} is not set`);
    accounts[name] = { email: email ?? "", password: password ?? "" };
  }

  if (problems.length > 0) {
    throw new Error(
      `The end to end suite refuses to run:\n${problems.map((problem) => `* ${problem}`).join("\n")}\nSee docs/e2e.md. Run pnpm --filter @gym/db e2e:seed for the accounts.`,
    );
  }
  return { supabaseUrl: new URL((env.E2E_SUPABASE_URL as string).trim()).origin, publishableKey: env.E2E_SUPABASE_PUBLISHABLE_KEY as string, accounts };
}
