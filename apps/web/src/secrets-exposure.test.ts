import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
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

// A .ts file read as TSX would take `<T>(a: T) => a` for markup and lose the code that follows
const parse = (text: string, file: string) =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
}

/** `process` or `globalThis.process` */
const isProcess = (node: ts.Node): boolean =>
  (ts.isIdentifier(node) && node.text === "process") ||
  (ts.isPropertyAccessExpression(node) && node.name.text === "process" && ts.isIdentifier(node.expression) && node.expression.text === "globalThis");

/** `process.env`, `process["env"]`, and `const { env } = process` */
const isProcessEnv = (node: ts.Node): boolean =>
  (ts.isPropertyAccessExpression(node) && node.name.text === "env" && isProcess(node.expression)) ||
  (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === "env" && isProcess(node.expression)) ||
  (ts.isVariableDeclaration(node) &&
    ts.isObjectBindingPattern(node.name) &&
    node.initializer !== undefined &&
    isProcess(node.initializer) &&
    node.name.elements.some((element) => (element.propertyName ?? element.name).getText() === "env"));

/** Every use of process.env, as written. The parser reads the code, so a comment or a string is never a use */
function envUses(text: string, file: string): { use: string; name: string | undefined }[] {
  const uses: { use: string; name: string | undefined }[] = [];
  walk(parse(text, file), (node) => {
    if (!isProcessEnv(node)) return;
    const parent = node.parent;
    if (ts.isPropertyAccessExpression(parent) && parent.expression === node) uses.push({ use: parent.getText(), name: parent.name.text });
    else if (ts.isElementAccessExpression(parent) && parent.expression === node) {
      const key = parent.argumentExpression;
      uses.push({ use: parent.getText(), name: ts.isStringLiteralLike(key) ? key.text : undefined });
    } else uses.push({ use: node.getText(), name: undefined });
  });
  return uses;
}

/** Every use of process.env that is not a NEXT_PUBLIC_ name or NODE_ENV, including dynamic keys and destructuring */
const badEnvUses = (text: string, file = "x.tsx"): string[] =>
  envUses(text, file)
    .filter(({ name }) => name === undefined || !/^(NEXT_PUBLIC_\w+|NODE_ENV)$/.test(name))
    .map(({ use }) => use);

/** True when "use server" is the first statement. A client gets a reference to these functions, never their code */
function isServerActions(text: string): boolean {
  return /^["']use server["']/.test(text.replace(/^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/, ""));
}

/** The module names a file loads at run time, null for one built at run time. `import type` and `export type` are erased by the compiler */
function runtimeImports(text: string, file: string): (string | null)[] {
  const found: (string | null)[] = [];
  const literal = (node: ts.Node | undefined) => (node && ts.isStringLiteralLike(node) ? node.text : null);
  walk(parse(text, file), (node) => {
    if (ts.isImportDeclaration(node)) {
      if (!node.importClause?.isTypeOnly) found.push(literal(node.moduleSpecifier));
    } else if (ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && !node.isTypeOnly) found.push(literal(node.moduleSpecifier));
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === "require")) found.push(literal(node.arguments[0]));
    }
  });
  return found;
}

type Module = { name: string; text: string };

/** Next.js runs these in the browser with no "use client" */
const BROWSER_ENTRIES = ["instrumentation-client.ts"];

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
  const paths = new Map(modules.filter((m) => isClientFile(m.text) || BROWSER_ENTRIES.includes(m.name)).map((m) => [m.name, m.name]));
  // A Map grows while it is read, so this walks every module reached from a client component once
  for (const [name, path] of paths) {
    const text = byName.get(name)!;
    if (isServerActions(text)) continue;
    for (const use of badEnvUses(text, name)) problems.push(`${path}: ${use}`);
    for (const spec of runtimeImports(text, name)) {
      if (spec === null) {
        problems.push(`${path}: imports a module named at run time`);
        continue;
      }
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
      for (const use of badEnvUses(f.text, f.name)) bad.push(`${f.name}: ${use}`);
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
    const shared = sourceFiles(join(SRC, "../../../packages/shared/src")).filter((path) => envUses(readFileSync(path, "utf8"), path).length > 0);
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

  it("is not misled by comments, strings or the way an import is written (self check)", () => {
    const secret = { name: "s.ts", text: "export const s = process.env.SOME_SECRET;" };
    const reaches = (text: string) => serverSecretsReachedByClients([{ name: "a.tsx", text: `"use client";\n${text}` }, secret]).length;
    for (const text of [
      "import {\n  s, // the user's; value\n} from './s';",
      "// see /api/*\nimport { s } from './s';\n/* end */",
      'const accept = "image/*";\nimport { s } from "./s";\n/* end */',
      'import x from "y"; import{s}from"./s";',
      "const s = () => import(`./s`);",
      'const s = require("./s");',
    ])
      expect(reaches(text), text).toBe(1);
    expect(reaches("const s = (n: string) => import(n);")).toBe(1);
    const generic = 'const id = <T>(a: T) => a;\nexport const k = process.env.K_SECRET;';
    expect(badEnvUses(generic, "a.ts")).toEqual(["process.env.K_SECRET"]);
    for (const text of ["globalThis.process.env.X", 'process["env"].X', "const { env } = process;"]) expect(badEnvUses(text), text).toHaveLength(1);
    expect(badEnvUses('const a = "process.env.X"; // process.env.Y')).toEqual([]);
    expect(serverSecretsReachedByClients([{ name: "instrumentation-client.ts", text: 'import "./s";' }, secret])).toHaveLength(1);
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
