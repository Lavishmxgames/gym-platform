import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Guards for issue 33 (docs/email-authentication.md). The emails are sent by Supabase Auth with its own templates, edited in the
 * dashboard. The repository must not hold a template or a local Supabase email config, and every file that gives Supabase a link
 * for an email must build it from `trustedOrigin()`. The https rule itself is covered by lib/origin.test.ts.
 */

const SRC = fileURLToPath(new URL(".", import.meta.url));
const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const SKIP = new Set(["node_modules", ".git", ".next", ".turbo", "dist", "coverage"]);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

/** Paths are relative to the repository, with forward slashes */
export function isEmailTemplatePath(path: string): boolean {
  if (/(^|\/)(mailer|email)[-_]?templates?(\/|\.|$)/i.test(path)) return true;
  return /(^|\/)supabase\/(.*\/)?[^/]+\.html?$/i.test(path);
}

export function isEmailAuthConfig(path: string, text: string): boolean {
  return /(^|\/)config\.toml$/.test(path) && /\[auth\.email\.(template|smtp)/.test(text);
}

describe("email authentication", () => {
  it("recognizes template paths", () => {
    expect(isEmailTemplatePath("supabase/templates/recovery.html")).toBe(true);
    expect(isEmailTemplatePath("supabase/deep/er/confirm.htm")).toBe(true);
    expect(isEmailTemplatePath("infra/email-templates/a.txt")).toBe(true);
    expect(isEmailTemplatePath("apps/web/mailer_templates.json")).toBe(true);
    expect(isEmailTemplatePath("supabase/migrations/0001.sql")).toBe(false);
    expect(isEmailTemplatePath("apps/web/public/index.html")).toBe(false);
  });

  it("recognizes a Supabase config with email templates or SMTP", () => {
    expect(isEmailAuthConfig("supabase/config.toml", "[auth.email.template.recovery]\nsubject = 'x'")).toBe(true);
    expect(isEmailAuthConfig("supabase/config.toml", "[auth.email.smtp]\nhost = 'x'")).toBe(true);
    expect(isEmailAuthConfig("supabase/config.toml", "[auth]\nsite_url = 'x'")).toBe(false);
    expect(isEmailAuthConfig("other.toml", "[auth.email.smtp]")).toBe(false);
  });

  it("has no email template files or email config in the repository", () => {
    const files = walk(REPO).map((path) => ({ path, rel: path.slice(REPO.length).replaceAll("\\", "/") }));
    expect(files.filter((f) => isEmailTemplatePath(f.rel)).map((f) => f.rel)).toEqual([]);
    const configs = files.filter((f) => /(^|\/)config\.toml$/.test(f.rel) && isEmailAuthConfig(f.rel, readFileSync(f.path, "utf8")));
    expect(configs.map((f) => f.rel)).toEqual([]);
  });

  it("builds every email link from the trusted origin, file by file", () => {
    const sources = walk(SRC).filter((p) => /\.(ts|tsx)$/.test(p) && !/\.test\.(ts|tsx)$/.test(p));
    const withRedirect = sources.map((p) => ({ p, text: readFileSync(p, "utf8") })).filter((f) => /\b(emailRedirectTo|redirectTo)\b/.test(f.text));
    expect(withRedirect.length).toBeGreaterThanOrEqual(2);
    for (const { p, text } of withRedirect) {
      // The callback route only names its own helper `redirectTo`, it does not give Supabase a link
      if (p.replaceAll("\\", "/").endsWith("auth/callback/route.ts")) continue;
      expect(text, p).toContain("trustedOrigin(");
      for (const redirect of text.match(/(emailRedirectTo|redirectTo):\s*`[^`]*`/g) ?? []) {
        expect(redirect, p).toMatch(/`\$\{origin\}\/auth\/callback\?/);
      }
      expect(text, p).not.toMatch(/(emailRedirectTo|redirectTo):\s*["'`]http:/);
    }
  });
});
