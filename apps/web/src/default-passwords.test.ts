import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Guard for docs/admin-access.md: no default, shared or temporary password value may be committed. It reads the tracked text
 * files and reports file and line only, never the value. It catches obvious shapes, not every secret: see "Limits" in the doc.
 */

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** Passwords that ship with software or that everybody tries first. Compared in lower case against a whole literal value */
const COMMON_DEFAULTS = new Set([
  "password", "passw0rd", "pass", "pw", "admin", "administrator", "root", "changeme", "change-me", "changeit", "default",
  "secret", "letmein", "welcome", "qwerty", "1234", "123456", "12345678", "123456789", "test", "temp", "temporary", "postgres", "supabase",
]);

/** A value that stands for a real one: empty, a <placeholder>, a variable or an obvious mask */
const PLACEHOLDER = /^(?:|<[^>]*>|\$\{?[A-Za-z_(].*|%[A-Za-z_]+%?|\*+|x{3,}|\.{3}|your[-_ ].*|replace[-_ ]me|\{\{.*\}\}|\{[A-Za-z_.]+\})$/i;

/**
 * Files where a password literal is allowed. Add an entry only after a review says it is an invented fixture, with the reason.
 * Test files and the end to end folders are skipped by kind (see isTestFile), so this list is for anything else.
 */
const ALLOWED: Record<string, string> = {};

const isTestFile = (name: string) => /\.(test|spec)\.(ts|tsx|mjs|js)$/.test(name) || /(^|\/)(e2e|__tests__|testing)\//.test(name);
const isCode = (name: string) => /\.(ts|tsx|mjs|cjs|js|ya?ml|sh|sql|toml|env)$/.test(name) || /(^|\/)(\.env[^/]*|Dockerfile[^/]*)$/.test(name);
const isEnvStyle = (name: string) => /\.(ya?ml|sh|toml|env)$/.test(name) || /(^|\/)(\.env[^/]*|Dockerfile[^/]*)$/.test(name);
const isDoc = (name: string) => /\.md$/.test(name);
const isLock = (name: string) => /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/.test(name);

// A key that ends in password, passwd, pwd or passphrase, then : or =, then a quoted literal. passwordVar or PASSWORD_FILE do not match
const QUOTED_ASSIGNMENT = /(?<![-_])(?:password|passwd|pwd|passphrase)["']?\s*(?::|=|:=)\s*(["'`])((?:(?!\1)[^\n\\])*)\1/gi;
// The same in an env, shell, yaml or toml file, with no quotes: DB_PASSWORD=value. Not used on code, where `x = await f()` is not a literal
const BARE_ASSIGNMENT = /^[ \t]*(?:export[ \t]+)?[A-Za-z0-9_.]*(?:password|passwd|pwd|passphrase)[ \t]*=[ \t]*([^\s"'`#]+)/gim;
// A connection URL that carries user:password@host
const URL_CREDENTIALS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@:"'`]+:([^\s/@"'`]+)@/gi;
// In documents: "temporary password is `value`", "default password: `value`"
const DOC_VALUE = /\b(?:temporary|temp|default|initial|shared|factory)\s+password\s*(?:is|:|=)\s*`([^`]+)`/gi;

type Hit = { line: number; kind: string };

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split("\n").length;
}

function isReal(value: string): boolean {
  return !PLACEHOLDER.test(value.trim());
}

/** What the guard reports for one file. Returns places only, never values */
export function findPasswordLiterals(name: string, text: string): Hit[] {
  const hits: Hit[] = [];
  if (isDoc(name)) {
    for (const m of text.matchAll(DOC_VALUE)) {
      if (isReal(m[1] ?? "")) hits.push({ line: lineOf(text, m.index ?? 0), kind: "password value in a document" });
    }
    for (const m of text.matchAll(URL_CREDENTIALS)) {
      if (isReal(m[1] ?? "")) hits.push({ line: lineOf(text, m.index ?? 0), kind: "password inside a URL" });
    }
    return hits;
  }
  for (const m of text.matchAll(QUOTED_ASSIGNMENT)) {
    const value = m[2] ?? "";
    if (isReal(value)) hits.push({ line: lineOf(text, m.index ?? 0), kind: COMMON_DEFAULTS.has(value.toLowerCase()) ? "common default password" : "password literal" });
  }
  for (const m of isEnvStyle(name) ? text.matchAll(BARE_ASSIGNMENT) : []) {
    const value = m[1] ?? "";
    if (isReal(value)) hits.push({ line: lineOf(text, m.index ?? 0), kind: COMMON_DEFAULTS.has(value.toLowerCase()) ? "common default password" : "password literal" });
  }
  for (const m of text.matchAll(URL_CREDENTIALS)) {
    if (isReal(m[1] ?? "")) hits.push({ line: lineOf(text, m.index ?? 0), kind: "password inside a URL" });
  }
  return hits;
}

function trackedFiles(): string[] {
  const out = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return out.split("\0").filter((name) => name !== "" && !isLock(name) && !isTestFile(name) && (isCode(name) || isDoc(name)));
}

describe("no default, shared or temporary password is committed", () => {
  const files = trackedFiles();

  it("finds the tracked files to scan", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files).toContain("docs/passwords.md");
    expect(files).toContain(".env.example");
  });

  it("has no password literal, common default or password in a URL outside the tests", () => {
    const bad: string[] = [];
    for (const name of files) {
      if (name in ALLOWED) continue;
      const path = join(ROOT, name);
      if (!existsSync(path)) continue;
      for (const hit of findPasswordLiterals(name, readFileSync(path, "utf8"))) bad.push(`${name}:${hit.line}: ${hit.kind}`);
    }
    expect(bad).toEqual([]);
  });

  it("keeps the allow list empty unless someone documents why, and every entry names a real file", () => {
    for (const [name, reason] of Object.entries(ALLOWED)) {
      expect(reason.length, name).toBeGreaterThan(20);
      expect(existsSync(join(ROOT, name)), name).toBe(true);
    }
  });

  it("commits no script that sets a temporary password through the Admin API", () => {
    const bad = files.filter((name) => isCode(name) && /\badmin\.(?:updateUserById|createUser)\(/.test(readFileSync(join(ROOT, name), "utf8")));
    expect(bad).toEqual([]);
  });
});

describe("the detector (invented strings)", () => {
  const kinds = (name: string, text: string) => findPasswordLiterals(name, text).map((h) => h.kind);

  it("flags a quoted password literal and a common default", () => {
    expect(kinds("a.ts", 'const password = "hunter-example-1";')).toEqual(["password literal"]);
    expect(kinds("a.ts", "const config = { dbPassword: 'admin' };")).toEqual(["common default password"]);
    expect(kinds("a.ts", 'const x = { "password": "Changeme" };')).toEqual(["common default password"]);
  });

  it("flags an env style assignment with a value, not an empty or placeholder one", () => {
    expect(kinds(".env.example", "DB_PASSWORD=postgres")).toEqual(["common default password"]);
    expect(kinds(".env.example", "export ADMIN_PASSWORD=some-invented-value")).toEqual(["password literal"]);
    expect(kinds(".env.example", "DB_PASSWORD=")).toEqual([]);
    expect(kinds(".env.example", "# E2E_USER_PASSWORD=")).toEqual([]);
    expect(kinds("ci.yml", "PGPASSWORD: ${{ secrets.X }}")).toEqual([]);
  });

  it("flags a password inside a URL and ignores placeholders", () => {
    expect(kinds("a.ts", 'const u = "postgres://app:invented-pass@localhost:5432/db";')).toEqual(["password inside a URL"]);
    expect(kinds("a.md", "Use `postgresql://postgres:<password>@<host>:5432/postgres`")).toEqual([]);
    expect(kinds("a.ts", "const u = `postgres://app:${pw}@localhost/db`;")).toEqual([]);
    expect(kinds("a.ts", 'const u = "postgres://app@localhost/db";')).toEqual([]);
  });

  it("ignores variable names, environment reads and placeholders", () => {
    expect(kinds("a.ts", 'const a = { passwordVar: "E2E_USER_PASSWORD" };')).toEqual([]);
    expect(kinds("a.ts", "const password = process.env.X;")).toEqual([]);
    expect(kinds("a.ts", 'const password = "";')).toEqual([]);
    expect(kinds("a.ts", 'const password = "<your password>";')).toEqual([]);
    expect(kinds("a.ts", 'autoComplete={mode === "login" ? "current-password" : "new-password"}')).toEqual([]);
    expect(kinds("a.ts", 'const k = "password";')).toEqual([]);
    expect(kinds("a.ts", 'return ok ? "wrong_password" : "save_failed";')).toEqual([]);
    expect(kinds("a.ts", "passphrase = await ask({ confirm: true });")).toEqual([]);
  });

  it("flags a temporary password value in a document, not the rule about it", () => {
    expect(kinds("a.md", "The temporary password is `invented-value-1`")).toEqual(["password value in a document"]);
    expect(kinds("a.md", "Type the email and a long random temporary password, at least 15 characters")).toEqual([]);
    expect(kinds("a.md", "The default password: `<value>`")).toEqual([]);
  });

  it("reports the line and never the value", () => {
    const hits = findPasswordLiterals("a.ts", 'line one\nconst password = "invented-7";');
    expect(hits).toEqual([{ line: 2, kind: "password literal" }]);
    expect(JSON.stringify(hits)).not.toContain("invented-7");
  });
});
