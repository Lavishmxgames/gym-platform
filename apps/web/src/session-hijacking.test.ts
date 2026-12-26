import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Guards for the session hijacking review (issue 45, docs/session-security.md). The scan reads the source text. The behavior of each action
 * is tested in its own file (account.test.ts, sign-out-everywhere.test.ts, auth.test.ts, proxy.test.ts).
 */
const SRC = fileURLToPath(new URL(".", import.meta.url));

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

const files = sourceFiles(SRC).map((path) => ({ name: relative(SRC, path).replaceAll("\\", "/"), text: readFileSync(path, "utf8") }));

/** Every place the app closes a session, with the scope it uses and why. The default of supabase-js is global, so a call with no scope is listed on purpose */
const SIGN_OUTS: Record<string, string[]> = {
  "app/actions/account.ts": ['{ scope: "others" }', '{ scope: "others" }', ""],
  "app/actions/auth.ts": ['{ scope: "local" }'],
  "app/actions/sign-out-everywhere.ts": ['{ scope: "global" }'],
  "app/[locale]/app/account/export/route.ts": ['{ scope: "local" }'],
};

describe("sign out scopes", () => {
  it("lists every call to signOut with its scope, and a new one needs a reviewed entry", () => {
    const found: Record<string, string[]> = {};
    for (const f of files) {
      const args = [...f.text.matchAll(/\.signOut\(([^)]*)\)/g)].map((m) => (m[1] ?? "").trim());
      if (args.length) found[f.name] = args;
    }
    expect(found).toEqual(SIGN_OUTS);
  });

  it("uses no scope at all only where the account is erased, and that call comes after the erase function", () => {
    const text = files.find((f) => f.name === "app/actions/account.ts")?.text ?? "";
    expect(text.indexOf("erase_my_account")).toBeGreaterThan(-1);
    expect(text.indexOf("auth.signOut()")).toBeGreaterThan(text.indexOf("erase_my_account"));
  });

  it("closes the other sessions after a password change and before an email change", () => {
    const text = files.find((f) => f.name === "app/actions/account.ts")?.text ?? "";
    const password = text.slice(text.indexOf("export async function updatePasswordAction"), text.indexOf("export async function changeEmailAction"));
    expect(password.indexOf("updateUser({ password")).toBeGreaterThan(-1);
    expect(password.indexOf('signOut({ scope: "others" })')).toBeGreaterThan(password.indexOf("updateUser({ password"));
    const email = text.slice(text.indexOf("export async function changeEmailAction"), text.indexOf("export async function eraseAccountAction"));
    expect(email.indexOf('signOut({ scope: "others" })')).toBeGreaterThan(email.indexOf("verifyCurrentPassword"));
    expect(email.indexOf("updateUser({ email")).toBeGreaterThan(email.indexOf('signOut({ scope: "others" })'));
  });
});

describe("session data stays out of the logs and the browser", () => {
  const SESSION_WORDS = /token|session|cookie|jwt|refresh|access|password|claims|user/i;

  it("prints nothing about a session beyond the fixed words of the allowlist", () => {
    const bad: string[] = [];
    for (const f of files) {
      for (const m of f.text.matchAll(/console\.(?:log|info|warn|error|debug|trace|dir)\(([^;]*)\);/g)) {
        const args = (m[1] ?? "").replace(/"[^"]*"/g, '""');
        if (SESSION_WORDS.test(args)) bad.push(`${f.name}: ${m[0].slice(0, 80)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("never stores a session or a token in the browser storage", () => {
    const bad = files
      .filter((f) => [...f.text.matchAll(/(?:local|session)Storage[^\n]*/g)].some((m) => /token|session|jwt/i.test(m[0].replace(/^(?:local|session)Storage/, ""))))
      .map((f) => f.name);
    expect(bad).toEqual([]);
  });

  it("creates no Supabase client in the browser, so scripts have no session to read", () => {
    const bad = files.filter((f) => f.text.includes("createBrowserClient")).map((f) => f.name);
    expect(bad).toEqual([]);
  });
});
