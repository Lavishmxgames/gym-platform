import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

// Guard for the review rule "no SQL concatenation, parameters only" (issue 35, CONTRIBUTING). It reads the source of the repository and fails
// on the shapes that build SQL from text. Every exception is listed below WITH its reason: add one only after a review says the text is a
// constant of the code and never comes from a person.

const root = join(import.meta.dirname, "..", "..", "..");
const SKIP = new Set(["node_modules", "dist", ".next", ".turbo", ".git", "coverage", "test-results", "playwright-report"]);

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (SKIP.has(entry.name)) return [];
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

const rel = (path: string) => relative(root, path).split(sep).join("/");
const isCode = (path: string) => /\.(ts|tsx|mjs|js)$/.test(path) && !/\.d\.m?ts$/.test(path);
const isTest = (path: string) => /\.test\.(ts|tsx)$/.test(path) || /\/(e2e|__tests__|testing)\//.test(rel(path));
const files = ["apps", "packages", "scripts"].flatMap((dir) => walk(join(root, dir))).filter(isCode);
const source = files.filter((path) => !isTest(path)).map((path) => ({ path: rel(path), lines: readFileSync(path, "utf8").split("\n") }));

/** Local maintenance scripts for a throwaway database, and the read only audit of the owner. They call `unsafe` with text that is a constant of the script or a number of the script, never a value from a person or from the app */
const UNSAFE_ALLOWED: Record<string, string> = {
  "packages/db/scripts/admin-concurrency.mjs": "rehearsal on a local or QAE database: runs the migration files and fixed statements",
  "packages/db/scripts/exercise-concurrency.mjs": "rehearsal on a local or QAE database: runs the migration files and fixed statements",
  "packages/db/scripts/restore-check.mjs": "creates the throwaway database of the restore check and its roles from a constant list",
  "packages/db/scripts/export-timing.mjs": "timing run on a local database: builds fixture rows with numbers of the script",
  "packages/db/scripts/audit.mjs": "read only audit: sends the one SELECT of audit-catalog.sql, a file of the repository checked by selectOnly, inside a read only transaction",
};

const stripComments = (line: string) => line.replace(/^\s*(\/\/|\*|\/\*).*$/, "");

describe("no SQL built from text (parameters only)", () => {
  it("scans the source of the apps, the packages and the scripts", () => {
    expect(source.some((file) => file.path === "apps/web/src/app/actions/programs.ts")).toBe(true);
    expect(source.some((file) => file.path.startsWith("packages/db/scripts/"))).toBe(true);
    expect(source.length).toBeGreaterThan(100);
  });

  it("uses `unsafe` only in the listed local scripts", () => {
    const found = source.filter((file) => file.lines.some((line) => /\.unsafe\(/.test(stripComments(line)))).map((file) => file.path);
    expect(found.filter((path) => !(path in UNSAFE_ALLOWED))).toEqual([]);
    // An entry that no longer needs its exception is removed, so the list does not grow stale
    expect(Object.keys(UNSAFE_ALLOWED).filter((path) => !found.includes(path))).toEqual([]);
  });

  it("keeps the raw helper of schema.ts to numbers of the code", () => {
    const lines = readFileSync(join(root, "packages/db/src/schema.ts"), "utf8").split("\n").filter((line) => /sql\.raw\(/.test(line));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).toMatch(/sql\.raw\(String\(limit\)\)/);
  });

  it("does not use the raw SQL helpers of the libraries", () => {
    const pattern = /\bsql\.raw\(|\bsql\.identifier\(|\bsql\.join\(|\.queryRawUnsafe\(|\.executeRaw\(|\bsql\.file\(/;
    // schema.ts writes the size limit of a CHECK constraint with `sql.raw(String(limit))`: a number constant of the code, in the schema definition
    const found = source.filter((file) => file.path !== "packages/db/src/schema.ts").flatMap((file) => file.lines.flatMap((line, index) => (pattern.test(stripComments(line)) ? [`${file.path}:${index + 1}`] : [])));
    expect(found).toEqual([]);
  });

  it("builds no filter string for PostgREST: no or(), no filter(), no match(), no textSearch() with text", () => {
    // `.filter(` is also the array method, so only a call with a string as its first argument counts
    const pattern = /\.(or|textSearch|match)\(|\.filter\(\s*["'`]/;
    const found = source.flatMap((file) => file.lines.flatMap((line, index) => (pattern.test(stripComments(line)) && !/\.match\(\s*\/|\.match\(\s*["'`]/.test(line) ? [`${file.path}:${index + 1}`] : [])));
    expect(found).toEqual([]);
  });

  it("names the table and the function with a literal", () => {
    // from("table") and rpc("function") with a fixed word. A variable there would let text choose what runs
    // Limits of the guard: it reads one line at a time and only knows clients named `supabase` or `client`. A call split over lines or a client with another name is not seen,
    // so a reviewer still reads new data access code. Rename or extend the regex when a new name for the client appears
    const pattern = /\bsupabase\s*\.(from|rpc)\(\s*(?!["'])|\bclient\s*\.(from|rpc)\(\s*(?!["'])/;
    const found = source.flatMap((file) => file.lines.flatMap((line, index) => (pattern.test(stripComments(line)) ? [`${file.path}:${index + 1}`] : [])));
    expect(found).toEqual([]);
  });

  it("restricts ilike and like to a pattern whose wildcards are escaped", () => {
    // The only one is the duplicate name lookup of the foods, and it escapes the backslash, the percent and the underscore first
    const found = source.flatMap((file) => file.lines.flatMap((line, index) => (/\.(ilike|like)\(/.test(stripComments(line)) ? [{ at: `${file.path}:${index + 1}`, line }] : [])));
    expect(found.map((hit) => hit.at.split(":")[0])).toEqual(["apps/web/src/app/actions/nutrition-foods.ts"]);
    expect(found[0]!.line).toContain("likeText(");
    const foods = readFileSync(join(root, "apps/web/src/app/actions/nutrition-foods.ts"), "utf8");
    expect(foods).toContain("text.replace(/[\\\\%_]/g,");
  });

  it("joins no text into a SQL statement outside a tagged template", () => {
    // A line that starts a statement inside an ordinary string or an untagged template and joins something into it: ${...} or + variable.
    // A tagged template (sql`...`) is parameterized by the library and is fine.
    const statement = /(["'`])\s*(SELECT\b|INSERT\s+INTO\b|UPDATE\s+[\w."]+\s+SET\b|DELETE\s+FROM\b|ALTER\s+TABLE\b|DROP\s+TABLE\b|CREATE\s+(TABLE|FUNCTION|POLICY)\b)/i;
    const found = source
      .filter((file) => !(file.path in UNSAFE_ALLOWED))
      .flatMap((file) =>
        file.lines.flatMap((line, index) => {
          const code = stripComments(line);
          const match = statement.exec(code);
          if (!match) return [];
          // A tag in front of the backtick (identifier or closing parenthesis) makes it a tagged template
          const before = code.slice(0, match.index);
          if (match[1] === "`" && /[\w$)\]]$/.test(before)) return [];
          const rest = code.slice(match.index);
          const joins = /\$\{/.test(rest) || /["'`]\s*\+\s*[\w(]|[\w)]\s*\+\s*["'`]/.test(rest);
          return joins ? [`${file.path}:${index + 1}`] : [];
        }),
      );
    expect(found).toEqual([]);
  });
});

describe("no SQL built from text in the migrations", () => {
  const migrations = walk(join(root, "packages", "db", "drizzle")).filter((path) => path.endsWith(".sql"));

  it("runs dynamic SQL only in the listed one time blocks, with %I or an object identity", () => {
    // EXECUTE of a built text in a migration. Each is a DO block that loops over catalog rows (names of tables or functions), never over a
    // person's text, and has no argument. A function that takes an argument and runs EXECUTE does not exist (see the test of the database)
    const allowed: Record<string, number> = {
      "0001_rls_policies.sql": 13, // DO blocks over the table list of the file, and app.enforce_rls (object identity of a new table, quoted by PostgreSQL)
      "0003_performance_advisor_fixes.sql": 4,
      "0020_execute_grants_sweep.sql": 2, // regprocedure text of pg_proc rows, quoted by PostgreSQL
    };
    const counts: Record<string, number> = {};
    for (const path of migrations) {
      const count = readFileSync(path, "utf8")
        .split("\n")
        .filter((line) => /^\s*EXECUTE\s+(format|')/.test(line)).length;
      if (count > 0) counts[path.split(sep).pop()!] = count;
    }
    expect(counts).toEqual(allowed);
  });
});
