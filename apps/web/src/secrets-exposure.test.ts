import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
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
const SERVER_ONLY = /SERVICE_ROLE|SUPABASE_SECRET_KEY|DATABASE_URL|TURNSTILE_SECRET|AUTH_THROTTLE_SECRET|CSP_ENFORCE|NUTRITION_ENABLED/;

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

/** True when "use server" is the first statement. A client gets a reference to these functions, never their code */
function isServerActions(text: string): boolean {
  return /^["']use server["']/.test(text.replace(/^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/, ""));
}

const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** The module names a file loads at run time. `import type` and `export type` are erased by the compiler */
function runtimeImports(text: string): string[] {
  const code = withoutComments(text);
  const statements = code.matchAll(/^\s*(?:import|export)\s+(?!type\s)(?:[^;'"]*?\sfrom\s+)?["']([^"']+)["']/gm);
  const dynamic = code.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g);
  return [...statements, ...dynamic].map((m) => m[1]!);
}

type Module = { name: string; text: string };

/**
 * Follows the imports of the client components, because a module they load is sent to the browser too. It returns the modules of the
 * app reached that read a variable that is not public, with the path that leads there, and the local imports it could not resolve.
 */
function serverSecretsReachedByClients(modules: Module[]): string[] {
  const byName = new Map(modules.map((m) => [m.name, m.text]));
  const find = (from: string, spec: string): string | null | undefined => {
    if (!spec.startsWith(".") && !spec.startsWith("@/")) return undefined; // a package
    if (/\.(css|json|svg|png|jpg|webp)$/.test(spec)) return undefined;
    const base = spec.startsWith("@/") ? spec.slice(2) : relative("/", resolve("/", dirname(from), spec)).replaceAll("\\", "/");
    return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((name) => byName.has(name)) ?? null;
  };
  const problems: string[] = [];
  const paths = new Map(modules.filter((m) => isClientFile(m.text)).map((m) => [m.name, m.name]));
  // A Map grows while it is read, so this walks every module reached from a client component once
  for (const [name, path] of paths) {
    const text = byName.get(name)!;
    if (isServerActions(text)) continue;
    for (const use of badEnvUses(withoutComments(text))) problems.push(`${path}: ${use}`);
    for (const spec of runtimeImports(text)) {
      const next = find(name, spec);
      if (next === null) problems.push(`${path}: cannot resolve ${spec}`);
      else if (next && !paths.has(next)) paths.set(next, `${path} > ${next}`);
    }
  }
  return problems;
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

  it("keeps every module that a client component loads away from server only variables", () => {
    expect(serverSecretsReachedByClients(files)).toEqual([]);
  });

  it("keeps the shared package, which both sides load, free of environment variables", () => {
    // The corpus holds the text "process.env" inside a hostile string that a test stores, it reads nothing
    const shared = sourceFiles(join(SRC, "../../../packages/shared/src")).filter(
      (path) => !path.endsWith("prompt-injection-corpus.ts") && /process\.env/.test(withoutComments(readFileSync(path, "utf8"))),
    );
    expect(shared).toEqual([]);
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

  it("finds a secret read by a module that a client component loads, however far (self check)", () => {
    const client = { name: "a.tsx", text: '"use client";\nimport { b } from "@/lib/b";' };
    const b = { name: "lib/b.ts", text: 'export { c } from "./c";' };
    const c = { name: "lib/c/index.ts", text: "export const c = process.env.SOME_SECRET;" };
    expect(serverSecretsReachedByClients([client, b, c])).toEqual(["a.tsx > lib/b.ts > lib/c/index.ts: process.env.SOME_SECRET"]);
    const lazy = { name: "a.tsx", text: '"use client";\nconst c = () => import("./lib/c");' };
    expect(serverSecretsReachedByClients([lazy, c])).toHaveLength(1);
    expect(serverSecretsReachedByClients([client])).toEqual(["a.tsx: cannot resolve @/lib/b"]);
  });

  it("does not follow types or server actions, which send no code to the browser (self check)", () => {
    const secret = { name: "s.ts", text: "export type T = string;\nexport const s = process.env.SOME_SECRET;" };
    const actions = { name: "actions.ts", text: '"use server";\nimport { s } from "./s";\nexport async function run() { return process.env.OTHER; }' };
    const client = { name: "a.tsx", text: '"use client";\nimport type { T } from "./s";\nimport { run } from "./actions";' };
    expect(serverSecretsReachedByClients([client, actions, secret])).toEqual([]);
  });

  it("flags dynamic and destructured process.env use", () => {
    expect(badEnvUses("const a = process.env[k];")).toHaveLength(1);
    expect(badEnvUses("const { X } = process.env;")).toHaveLength(1);
    expect(badEnvUses("const a = process.env.SOME_NAME;")).toHaveLength(1);
    expect(badEnvUses("const a = process.env['SOME_NAME'];")).toHaveLength(1);
    expect(badEnvUses("const a = process.env.NEXT_PUBLIC_X + process.env.NODE_ENV + process.env['NEXT_PUBLIC_Y'];")).toEqual([]);
  });
});
