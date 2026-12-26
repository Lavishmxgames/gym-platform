import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Guards for docs/secrets-inventory.md: no secret may reach the browser or the logs. Names only, never values.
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

const SECRET_WORDS = /SERVICE_ROLE|SECRET|PRIVATE|PASSWORD|TOKEN|DATABASE_URL/i;
const SERVER_ONLY = /SERVICE_ROLE|SUPABASE_SECRET_KEY|DATABASE_URL|TURNSTILE_SECRET|CSP_ENFORCE|NUTRITION_ENABLED/;

/** True when "use client" is the first statement, after any comments. */
function isClientFile(text: string): boolean {
  const body = text.replace(/^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/, "");
  return /^["']use client["']/.test(body);
}

/** Every use of process.env that is not a NEXT_PUBLIC_ literal or NODE_ENV, including dynamic keys and destructuring. */
function badEnvUses(text: string): string[] {
  const bad: string[] = [];
  for (const m of text.matchAll(/process\.env(\.[A-Za-z0-9_]+|\[\s*(?:["'`][A-Za-z0-9_]+["'`])?[^\]]*\])?/g)) {
    const use = m[0];
    const ok = /^process\.env\.(NEXT_PUBLIC_[A-Za-z0-9_]+|NODE_ENV)$/.test(use) || /^process\.env\[\s*["'`](NEXT_PUBLIC_[A-Za-z0-9_]+|NODE_ENV)["'`]\s*\]$/.test(use);
    if (!ok) bad.push(use);
  }
  return bad;
}

describe("secrets stay out of the browser and the logs", () => {
  it("finds source files to scan", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it("has no NEXT_PUBLIC_ variable with a secret looking name", () => {
    const bad: string[] = [];
    for (const f of files) {
      for (const m of f.text.matchAll(/NEXT_PUBLIC_[A-Z0-9_]+/g)) {
        if (SECRET_WORDS.test(m[0])) bad.push(`${f.name}: ${m[0]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("never names the service role, the secret key or the database url in the web app", () => {
    const bad = files.filter((f) => /SERVICE_ROLE|service_role|SUPABASE_SECRET_KEY|DATABASE_URL/.test(f.text)).map((f) => f.name);
    expect(bad).toEqual([]);
  });

  it("keeps client components away from server only variables and the server client", () => {
    const clients = files.filter((f) => isClientFile(f.text));
    expect(clients.length).toBeGreaterThan(0);
    const bad: string[] = [];
    for (const f of clients) {
      for (const use of badEnvUses(f.text)) bad.push(`${f.name}: ${use}`);
      if (SERVER_ONLY.test(f.text)) bad.push(`${f.name}: server only name`);
      if (/from\s+["']@\/lib\/supabase\/(server|proxy)["']/.test(f.text) && !/import\s+type/.test(f.text)) {
        bad.push(`${f.name}: imports the server client`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("does not print environment values in logging calls", () => {
    const bad: string[] = [];
    for (const f of files) {
      for (const m of f.text.matchAll(/console\.(log|info|warn|error|debug)\(([^;]*)\)/g)) {
        if (/process\.env|\bgetSupabaseEnv\b|\bsupabaseEnv\b/.test(m[2] ?? "")) bad.push(`${f.name}: ${m[0].slice(0, 40)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("detects a secret looking public name (self check)", () => {
    expect(SECRET_WORDS.test("NEXT_PUBLIC_SERVICE_ROLE_KEY")).toBe(true);
    expect(SECRET_WORDS.test("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY")).toBe(false);
  });

  it("detects a client directive after a comment header", () => {
    expect(isClientFile('"use client";\nimport x from "y";')).toBe(true);
    expect(isClientFile('// header\n/* licence\n text */\n"use client";\n')).toBe(true);
    expect(isClientFile('import x from "y";\n"use client";')).toBe(false);
    expect(isClientFile("export const a = 1;")).toBe(false);
  });

  it("flags dynamic and destructured process.env use", () => {
    expect(badEnvUses("const a = process.env[k];")).toHaveLength(1);
    expect(badEnvUses("const { X } = process.env;")).toHaveLength(1);
    expect(badEnvUses("const a = process.env.SOME_NAME;")).toHaveLength(1);
    expect(badEnvUses("const a = process.env['SOME_NAME'];")).toHaveLength(1);
    expect(badEnvUses("const a = process.env.NEXT_PUBLIC_X + process.env.NODE_ENV + process.env['NEXT_PUBLIC_Y'];")).toEqual([]);
  });
});
