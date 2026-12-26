import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Guards for docs/backdoors.md (issue 39): no hidden way in. It reads source files only.
 * Every environment variable the web app reads is listed with what it does and what happens when it is set in Production. A new variable, a new
 * header or query parameter that the app reads, a debug or test route, a database client or a hard coded token fails here until it is reviewed.
 * Limits: it reads only .ts, .tsx and .mjs files under apps/web/src plus next.config.mjs. It does not read .js, .cjs or .mts files, apps/web/e2e,
 * playwright.config.ts or the scripts of the repository, which were searched by hand only (docs/backdoors.md). The header check sees
 * headers.get("x") and "x-..." literals, not headers["x"], .has() or forEach. A computed name or a value built at run time is not seen.
 * Related and not repeated: secrets-exposure.test.ts (secrets in the browser and the logs), backend-attacks.test.ts (every action and route is
 * listed in security-inventory.ts), proxy.test.ts, vercel-config.test.ts and apps/web/e2e/guard.test.ts.
 */

const SRC = fileURLToPath(new URL(".", import.meta.url));
const WEB = join(SRC, "..");
const ROOT = join(WEB, "..", "..");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx|mjs)$/.test(name) && !/\.test\.(ts|tsx|mjs)$/.test(name)) out.push(path);
  }
  return out;
}

const norm = (path: string) => path.replaceAll("\\", "/");
// Test support files sit in src but never ship: they are not part of the app
const TEST_SUPPORT = ["src/test-supabase.ts", "src/test-setup.ts"];
/** The text without comments, so a word in a comment is not a use */
const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1");
const files = [...sourceFiles(SRC), join(WEB, "next.config.mjs")]
  .map((path) => ({ name: norm(relative(WEB, path)), text: stripComments(readFileSync(path, "utf8")) }))
  .filter((file) => !TEST_SUPPORT.includes(file.name));
const environments = readFileSync(join(ROOT, "docs", "environments.md"), "utf8");

/** Every variable that the web app reads. Only the first two are required, all the others change nothing about who may sign in or see data */
type EnvEntry = { gatesAuth: false; defaultValue: string; inProduction: string };
const ENV: Record<string, EnvEntry> = {
  NEXT_PUBLIC_SUPABASE_URL: { gatesAuth: false, defaultValue: "none, required", inProduction: "The gym-dev project. Without it every request that needs the database fails closed" },
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: { gatesAuth: false, defaultValue: "none, required", inProduction: "The public key. Row level security decides access, so the key opens nothing by itself" },
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: { gatesAuth: false, defaultValue: "unset, no CAPTCHA", inProduction: "Set. It only adds a CAPTCHA widget, it never skips a check" },
  CSP_ENFORCE: { gatesAuth: false, defaultValue: "unset, the content policy only reports", inProduction: "Not set today. Only the exact text true makes the policy block, it cannot loosen anything" },
  NUTRITION_ENABLED: { gatesAuth: false, defaultValue: "unset, nutrition is off", inProduction: "true. A release switch for one feature, the data stays owner only in the database either way" },
  AUTH_THROTTLE_SECRET: { gatesAuth: false, defaultValue: "unset, sign in and recovery answer unavailable (fail closed)", inProduction: "Set, at least 32 random characters. It only keys the hashes of the attempt limits, it never lets anyone in, and a missing one refuses the attempt" },
  NODE_ENV: { gatesAuth: false, defaultValue: "set by Next.js", inProduction: "production. Only the secure flag of two cookies and the development scripts of the content policy depend on it" },
};

/** The files that may read NODE_ENV, each with the one thing it changes. Neither touches a session, a role or a check of access */
const NODE_ENV_FILES: Record<string, string> = {
  "src/i18n/routing.ts": "the secure flag of the language cookie",
  "src/lib/supabase/cookies.ts": "the secure flag of the session cookies (cookie-theft.md)",
  "src/lib/csp.ts": "the development allowance of the content policy (unsafe-eval for the hot reload)",
};

/** Files that hand the whole environment to a function. Each one reads only the names listed above */
const WHOLE_ENV_FILES = ["src/lib/csp.ts"];

/** The only headers the app reads by a literal name. None of them grants anything (x-real-ip and x-vercel-forwarded-for only key the attempt limit per address, see auth-throttle.ts). x-gym-pathname is overwritten by the proxy on every request */
const HEADERS = ["x-vercel-ip-country", "x-gym-pathname", "x-forwarded-host", "x-real-ip", "x-vercel-forwarded-for", "host", "origin", "content-type", "content-length", "content-disposition"];

/** Headers the app only sets on a response, never reads */
const RESPONSE_HEADERS = ["x-content-type-options"];

/** The only query parameters read in the app. The next path is checked by safeRedirectPath, the code is one time and bound to the verifier cookie */
const QUERY_PARAMS = ["code", "next"];

const FORBIDDEN_SEGMENTS = ["debug", "test", "tests", "dev", "admin", "e2e", "internal", "seed", "sandbox", "playground", "mock", "mocks", "backdoor", "bypass", "impersonate", "sudo", "god", "root", "superuser", "preview", "healthz", "phpinfo", "console", "graphql", "swagger", "docs-api"];

describe("environment variables", () => {
  it("finds the source files", () => {
    expect(files.length).toBeGreaterThan(40);
  });

  it("reads only the variables listed with their default and what happens in Production", () => {
    const used = new Set<string>();
    const bare: string[] = [];
    for (const { name, text } of files) {
      for (const m of text.matchAll(/process\.env(?:\.([A-Za-z0-9_]+)|\[\s*["'`]([A-Za-z0-9_]+)["'`]\s*\])?/g)) {
        const variable = m[1] ?? m[2];
        if (variable) used.add(variable);
        else bare.push(name);
      }
    }
    expect([...used].filter((variable) => !(variable in ENV))).toEqual([]);
    // A whole environment object, or a computed key, hides what is read. Only the listed files may do it
    expect([...new Set(bare)].filter((name) => !WHOLE_ENV_FILES.some((allowed) => name.endsWith(allowed)))).toEqual([]);
  });

  it("lists no variable that the app never reads, so the table cannot drift", () => {
    const text = files.map((f) => f.text).join("\n");
    for (const variable of Object.keys(ENV)) expect(text, variable).toContain(variable);
  });

  it("writes every variable in docs/environments.md, except NODE_ENV", () => {
    for (const variable of Object.keys(ENV).filter((v) => v !== "NODE_ENV")) expect(environments, variable).toContain(`\`${variable}\``);
  });

  it("has no variable that gates authentication and a written answer for each in Production", () => {
    for (const [variable, entry] of Object.entries(ENV)) {
      expect(entry.gatesAuth, variable).toBe(false);
      expect(entry.defaultValue.length, variable).toBeGreaterThan(5);
      expect(entry.inProduction.length, variable).toBeGreaterThan(20);
    }
  });

  it("reads NODE_ENV only in the listed files, and never VERCEL_ENV, VERCEL_URL or another platform switch", () => {
    const readers = files.filter((f) => /\bNODE_ENV\b/.test(f.text)).map((f) => f.name);
    expect(readers.sort()).toEqual(Object.keys(NODE_ENV_FILES).sort());
    for (const { name, text } of files) {
      expect(/\bVERCEL(?:_[A-Z_]+)?\b|\bNEXT_RUNTIME\b|\bNEXT_PHASE\b/.test(text.replace(/x-vercel-ip-country/g, "")), `${name} reads a platform variable`).toBe(false);
    }
  });

  it("does not use NODE_ENV in a path that decides access: no action, route, page or session code", () => {
    for (const { name, text } of files) {
      if (/\bNODE_ENV\b/.test(text)) expect(name, "NODE_ENV in an access path").toMatch(/^src\/(i18n\/routing|lib\/supabase\/cookies|lib\/csp)\.ts$/);
    }
  });

  it("keeps the NEXT_PUBLIC_ variables the only ones that reach the browser, none with a secret name", () => {
    const publicOnes = Object.keys(ENV).filter((v) => v.startsWith("NEXT_PUBLIC_"));
    expect(publicOnes.sort()).toEqual(["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_TURNSTILE_SITE_KEY"]);
  });
});

describe("headers, query parameters and routes that could open a way in", () => {
  it("reads only the listed request headers by name", () => {
    const seen = new Set<string>();
    for (const { name, text } of files) {
      for (const m of text.matchAll(/\bheaders?(?:\(\))?\)?\.get\(\s*["'`]([^"'`]+)["'`]\s*\)/g)) seen.add(m[1]!.toLowerCase());
      // next.config.mjs sets response headers, they are not read
      if (name !== "next.config.mjs") for (const m of text.matchAll(/["'`](x-[a-z0-9-]+)["'`]/gi)) seen.add(m[1]!.toLowerCase());
    }
    expect([...seen].filter((header) => !HEADERS.includes(header) && !RESPONSE_HEADERS.includes(header))).toEqual([]);
  });

  it("reads only the listed query parameters", () => {
    const seen = new Set<string>();
    for (const { text } of files) for (const m of text.matchAll(/searchParams\.get\(\s*["'`]([^"'`]+)["'`]\s*\)/g)) seen.add(m[1]!);
    expect([...seen].filter((param) => !QUERY_PARAMS.includes(param))).toEqual([]);
  });

  it("does not read the query string by a computed name", () => {
    for (const { name, text } of files) {
      expect(/searchParams\.get\(\s*[^"'`\s)]/.test(text), `${name} reads a query parameter by a computed name`).toBe(false);
    }
  });

  it("has no folder, page or route named like a debug, test, admin or internal door", () => {
    const bad: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (!statSync(path).isDirectory()) continue;
        const segment = name.replace(/^\[+\.*|\]+$/g, "").replace(/^_+/, "").toLowerCase();
        if (FORBIDDEN_SEGMENTS.includes(segment) || /^(?:debug|test|dev)[-_]/.test(segment)) bad.push(norm(relative(SRC, path)));
        walk(path);
      }
    };
    walk(join(SRC, "app"));
    expect(bad).toEqual([]);
  });

  it("has no hard coded token, key, JWT or Authorization header in the source", () => {
    const rules: [string, RegExp][] = [
      ["a JWT", /\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/],
      ["a secret key", /\bsb_secret_[A-Za-z0-9]+/],
      ["a publishable key value", /\bsb_publishable_[A-Za-z0-9_]{12,}/],
      ["a bearer value", /["'`]Bearer\s+[A-Za-z0-9._-]{8,}/],
      ["an Authorization header", /\bauthorization\s*:/i],
      ["a service role name", /service_role|SERVICE_ROLE|supabase_admin/],
      ["a hard coded password", /\bpassword\s*[:=]\s*["'`][^"'`$\s]{6,}["'`]/i],
    ];
    const hits = files.flatMap(({ name, text }) => rules.filter(([, rule]) => rule.test(text)).map(([what]) => `${name}: ${what}`));
    expect(hits).toEqual([]);
  });

  it("has no hard coded email address or uuid that could grant access", () => {
    const hits = files.flatMap(({ name, text }) => {
      const found: string[] = [];
      if (/[A-Za-z0-9._%+-]+@(?!example\.|x\.test)[A-Za-z0-9-]+\.[A-Za-z]{2,}/.test(text)) found.push("email");
      if (/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i.test(text)) found.push("uuid");
      return found.map((what) => `${name}: ${what}`);
    });
    expect(hits).toEqual([]);
  });

  it("does not compare a role to a literal in the web code: roles are decided by the database", () => {
    const hits = files.filter(({ text }) => /\.role\s*[!=]==?\s*["'`](?:admin|coach)["'`]|["'`](?:admin|coach)["'`]\s*[!=]==?\s*\w*\.?role\b/.test(text)).map((f) => f.name);
    expect(hits).toEqual([]);
  });
});

describe("the web app holds no database client or privileged connection", () => {
  it("imports no postgres, pg, drizzle or database package in the source", () => {
    const hits = files.filter(({ text }) => /from\s+["'`](?:postgres|pg|pg-native|drizzle-orm[^"'`]*|@gym\/db|@electric-sql\/pglite)["'`]|require\(\s*["'`](?:postgres|pg|drizzle-orm)/.test(text)).map((f) => f.name);
    expect(hits).toEqual([]);
  });

  it("lists no database or admin package in the dependencies of the web app", () => {
    const manifest = JSON.parse(readFileSync(join(WEB, "package.json"), "utf8")) as { dependencies?: Record<string, string> };
    expect(Object.keys(manifest.dependencies ?? {}).filter((name) => /^(?:postgres|pg|pg-native|drizzle-orm|drizzle-kit|@gym\/db)$/.test(name))).toEqual([]);
  });

  it("keeps the only e2e entry point in the guarded folder, with no switch in the app that the suite could flip", () => {
    expect(existsSync(join(WEB, "e2e", "guard.ts"))).toBe(true);
    for (const { name, text } of files) expect(/\bE2E_[A-Z_]+\b/.test(text), `${name} reads an E2E variable`).toBe(false);
  });
});
