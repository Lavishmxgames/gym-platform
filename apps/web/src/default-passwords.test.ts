import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findAdminApiUse, findPasswordLiterals, isCode, isDoc, isLock, isMessages, isPlaceholder, isTestFile } from "./lib/password-guard";

/**
 * Guard for docs/admin-access.md: no default, shared or temporary password value may be committed. It reads the tracked text
 * files and reports file and line only, never the value. It catches obvious shapes, not every secret: see "Limits" in the doc.
 * The detector lives in lib/password-guard.ts (a helper that no app code imports) so this test file imports no other test.
 */

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/**
 * Files where a password literal is allowed. An entry skips the WHOLE file, so add one only after a review says the file holds invented
 * fixtures and nothing else, with the reason. Test files and the end to end folders are skipped by kind (see isTestFile).
 */
const ALLOWED = new Map<string, string>([]);

function tracked(): string[] {
  const out = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return out.split("\0").filter((name) => name !== "" && !isLock(name) && !isMessages(name) && existsSync(join(ROOT, name)));
}

const files = tracked();
const textOf = (name: string) => readFileSync(join(ROOT, name), "utf8");

describe("no default, shared or temporary password is committed", () => {
  it("finds the tracked files to scan", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files).toContain("docs/passwords.md");
    expect(files).toContain(".env.example");
  });

  it("has no password literal, common default, SQL password or password in a URL outside the tests", () => {
    const bad: string[] = [];
    for (const name of files) {
      if (isTestFile(name) || ALLOWED.has(name) || !(isCode(name) || isDoc(name))) continue;
      for (const hit of findPasswordLiterals(name, textOf(name))) bad.push(`${name}:${hit.line}: ${hit.kind}`);
    }
    expect(bad).toEqual([]);
  });

  it("keeps the allow list empty unless someone documents why, and every entry names a real file", () => {
    for (const [name, reason] of ALLOWED) {
      expect(reason.length, name).toBeGreaterThan(20);
      expect(existsSync(join(ROOT, name)), name).toBe(true);
    }
  });

  it("commits no script or helper that creates a user or sets a password through the Admin API", () => {
    // Test files are skipped, but the helpers of the end to end folders are scanned
    const bad = files.filter((name) => isCode(name) && !/\.(test|spec)\./.test(name) && findAdminApiUse(textOf(name)).length > 0);
    expect(bad).toEqual([]);
  });

  it("calls the role function only from the database package and its migrations", () => {
    const fn = ["set", "role"].join("_");
    const allowedHere = (name: string) => name.startsWith("packages/db/") || name.startsWith("supabase/migrations/") || name === "apps/web/src/default-passwords.test.ts";
    const bad = files.filter((name) => isCode(name) && !allowedHere(name) && textOf(name).includes(fn));
    expect(bad).toEqual([]);
  });
});

describe("the detector (invented strings)", () => {
  const kinds = (name: string, text: string) => findPasswordLiterals(name, text).map((h) => h.kind);
  const none = (name: string, text: string) => expect(kinds(name, text)).toEqual([]);
  const flagged = (name: string, text: string, kind = "password literal") => expect(kinds(name, text)).toEqual([kind]);

  it("flags quoted assignments, with an underscore before the key", () => {
    flagged("a.sh", 'DB_PASSWORD="invented-1"');
    flagged("a.sh", "export DB_PASSWORD='invented-1'");
    flagged("a.ts", 'const ADMIN_PASSWORD = "invented-1";');
    flagged("a.ts", "const o = { user_password: 'invented-1' };");
    flagged("a.ts", 'const x = { current_password: "invented-1" };');
    flagged("a.ts", 'const password = "hunter-example-1";');
    flagged("a.ts", 'const password: string = "invented-1";');
    flagged("a.ts", 'const x = { "password": "invented-1" };');
    flagged("a.ts", "const config = { dbPassword: 'admin' };", "common default password");
    flagged("a.ts", 'const x = { password: "Changeme" };', "common default password");
    flagged("a.ts", "const x = { password: `invented-1` };");
  });

  it("flags env, yaml and Docker lines", () => {
    flagged(".env.example", "DB_PASSWORD=postgres", "common default password");
    flagged(".env.example", "export ADMIN_PASSWORD=invented-1");
    flagged("c.yml", "POSTGRES_PASSWORD: postgres", "common default password");
    flagged("c.yml", "    password: invented-1");
    flagged("c.yml", "      - POSTGRES_PASSWORD=invented-1");
    flagged("c.yml", 'password: "invented-1"');
    flagged("Dockerfile", "ENV DB_PASSWORD invented-1");
    flagged("Dockerfile", "ENV DB_PASSWORD=invented-1");
    flagged("Dockerfile", "ARG DB_PASSWORD=invented-1");
    flagged("app.ini", "password = invented-1");
  });

  it("flags SQL passwords", () => {
    flagged("a.sql", "CREATE ROLE app LOGIN PASSWORD 'invented-1';");
    flagged("a.sql", "ALTER USER app WITH PASSWORD 'invented-1';");
    flagged("a.sql", "CREATE ROLE app WITH ENCRYPTED PASSWORD 'invented-1';");
    none("a.sql", "CREATE ROLE app NOLOGIN;");
  });

  it("flags a password inside a URL, with a user, without one, or in the query", () => {
    flagged("a.ts", 'const u = "postgres://app:invented-1@localhost:5432/db";', "password inside a URL");
    flagged("a.ts", 'const u = "redis://:invented-1@host:6379";', "password inside a URL");
    flagged("a.ts", 'const u = "https://host/path?user=a&password=invented-1";', "password inside a URL");
    flagged("a.ts", 'const u = "https://host/path?password=invented-1";', "password inside a URL");
    none("a.md", "Use `postgresql://postgres:<password>@<host>:5432/postgres`");
    none("a.ts", "const u = `postgres://app:${pw}@localhost/db`;");
    none("a.ts", 'const u = "postgres://app@localhost/db";');
    none("a.ts", 'const u = "https://host/path?password=${PW}";');
  });

  it("flags a password value in a document, in English and Spanish, with or without backticks", () => {
    const doc = "password value in a document";
    flagged("a.md", "The temporary password is `invented-1`", doc);
    flagged("a.md", "The temporary password is: `invented-1`", doc);
    flagged("a.md", "The temporary password was `invented-1`", doc);
    flagged("a.md", "The default admin password is `invented-1`", doc);
    flagged("a.md", "The default password for admin is `invented-1`", doc);
    flagged("a.md", 'The initial password is "invented-1"', doc);
    flagged("a.md", "The shared password: **invented-1**", doc);
    flagged("a.md", "The temporary password is Invented-1x", doc);
    flagged("a.es.md", "La contraseña temporal es `invented-1`", doc);
    flagged("a.es.md", "La contraseña por defecto es: invented-1x", doc);
    flagged("a.es.md", "Contraseña inicial: `invented-1`", doc);
    flagged("a.es.md", "La contraseña compartida = «invented-1»", doc);
    none("a.md", "Type the email and a long random temporary password, at least 15 characters");
    none("a.md", "The temporary password is set by the owner");
    none("a.md", "The default password: `<value>`");
    none("a.es.md", "La contraseña temporal es larga y aleatoria");
  });

  it("scans fenced blocks of markdown with the code rules", () => {
    flagged("a.md", "Text\n```sh\nexport DB_PASSWORD=invented-1\n```\nMore");
    flagged("a.mdx", "```yaml\npassword: invented-1\n```");
    flagged("a.md", "```sql\nCREATE ROLE a LOGIN PASSWORD 'invented-1';\n```");
    none("a.md", "```sh\nexport DB_PASSWORD=<password>\n```");
    none("a.md", "Outside a block, password: invented-1 is only prose");
  });

  it("accepts only real placeholders", () => {
    for (const ok of ["", "<password>", "<your password>", "${DB_PASSWORD}", "$DB_PASSWORD", "$(cat /run/x)", "${{ secrets.X }}", "{{ vault }}", "your-password", "your_password"]) {
      expect(isPlaceholder(ok), ok).toBe(true);
    }
    for (const bad of ["$ecret123x", "$name", "x", "xxx", "...", "changeme", "abc${X}"]) expect(isPlaceholder(bad), bad).toBe(false);
    flagged("a.ts", 'const password = "$ecret123x";');
    none("a.yml", "password: ${{ secrets.X }}");
  });

  it("stays clean on names, environment reads and types", () => {
    none("a.sh", "DB_PASSWORD_FILE=/run/secrets/x");
    none("a.sh", "PASSWORD_HASH=abc");
    none("a.ts", "const password_hash = 'abc';");
    none("a.ts", "const x = { password: z.string().min(15) };");
    none(".env.example", "E2E_USER_PASSWORD=");
    none(".env.example", "# E2E_USER_PASSWORD=");
    none("a.ts", "const password = process.env.X;");
    none("a.ts", 'const a = { passwordVar: "E2E_USER_PASSWORD", passwordFile: "x" };');
    none("a.ts", 'const password = "";');
    none("a.ts", 'const password = "<your password>";');
    none("a.ts", 'autoComplete={mode === "login" ? "current-password" : "new-password"}');
    none("a.ts", 'const k = "password";');
    none("a.ts", 'return ok ? "wrong_password" : "save_failed";');
    none("a.ts", "passphrase = await ask({ confirm: true });");
    none("Dockerfile", "ARG DB_PASSWORD");
    none("a.yml", "PGPASSWORD: ${{ secrets.X }}");
  });

  it("finds the Admin API calls in every shape and leaves other names alone", () => {
    const create = ["create", "User"].join("");
    const update = ["update", "User", "ById"].join("");
    const path = "/auth/v1/admin/" + "users";
    expect(findAdminApiUse(`await supabase.auth.admin.${create}({});`)).toEqual([1]);
    expect(findAdminApiUse(`await client\n  .auth\n  .admin\n  .${update}(id, {});`)).toEqual([4]);
    expect(findAdminApiUse(`const { ${create} } = client.auth.admin;`)).toEqual([1]);
    expect(findAdminApiUse(`admin?.${create}<T>(x)`)).toEqual([1]);
    expect(findAdminApiUse(`admin["${update}"](id)`)).toEqual([1]);
    expect(findAdminApiUse(`fetch(base + "${path}")`)).toEqual([1]);
    expect(findAdminApiUse("const created = await makeUser();\nconst updated = 1;")).toEqual([]);
  });

  it("reports the line and never the value", () => {
    const hits = findPasswordLiterals("a.ts", 'line one\nconst password = "invented-7";');
    expect(hits).toEqual([{ line: 2, kind: "password literal" }]);
    expect(JSON.stringify(hits)).not.toContain("invented-7");
  });

  it("does not backtrack catastrophically on long or hostile lines", () => {
    const big = 1024 * 1024;
    const cases: Array<[string, string]> = [
      ["a.ts", `const password = "${"a".repeat(big)}`],
      ["a.ts", 'password: "'.repeat(big / 11)],
      ["a.ts", "://".repeat(big / 3)],
      ["a.ts", "http://".repeat(big / 7)],
      ["a.ts", "a.".repeat(big / 2) + "://"],
      ["a.ts", "a:b@".repeat(big / 4)],
      ["a.md", "temporary ".repeat(big / 10)],
      ["a.es.md", "contraseña temporal ".repeat(big / 20)],
      ["c.yml", "ENV " + "A".repeat(big) + "PASSWORD"],
      ["a.sql", "password '".repeat(big / 10)],
    ];
    for (const [name, text] of cases) {
      const start = performance.now();
      findPasswordLiterals(name, text);
      expect(performance.now() - start, `${name} ${text.slice(0, 12)}`).toBeLessThan(2000);
    }
  });
});
