import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Guard for ADR 0039: no storage bucket is created public unless the migration cites an existing ADR.
// It reads migration text only. Buckets made by hand in the Supabase dashboard are an owner check.
// To cite an ADR, put it in a string literal, because comments are stripped before the scan, for example
// COMMENT ON SCHEMA storage IS 'ADR 0040: public bucket for the logo';
// If a supabase/config.toml with a [storage.buckets] section ever appears, scan it here too.

const root = join(import.meta.dirname, "..");
const migrationsDir = join(root, "drizzle");
const adrDir = join(root, "..", "..", "docs", "adr");

const stripComments = (sql: string) => sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");

// storage.buckets, "storage"."buckets", storage . buckets, storage.create_bucket(...), create_bucket(...)
const BUCKET_REF = /"?\bstorage\b"?\s*\.\s*"?(buckets|create_bucket)\b"?|\bcreate_bucket\s*\(/i;
const TRUTHY = /\btrue\b|'\s*(t|true|y|yes|on|1)\s*'/i;

/** True when one statement may create or open a public bucket. */
function statementOpensPublicBucket(statement: string): boolean {
  if (!BUCKET_REF.test(statement)) return false;
  // Drop the schema qualifier so public.table is not read as the column public
  const noSchema = statement.replace(/"?\bpublic\b"?\s*\.\s*/gi, " ");
  if (/\bcreate_bucket\b/i.test(noSchema)) return TRUTHY.test(noSchema);
  const at = noSchema.search(/\bpublic\b/i);
  return at >= 0 && TRUTHY.test(noSchema.slice(at));
}

function opensPublicBucket(sql: string): boolean {
  return stripComments(sql).split(";").some(statementOpensPublicBucket);
}

/** True when the SQL cites, outside comments, an ADR that exists in the list. ADR 0000 and 0039 do not count. */
function citesExistingAdr(sql: string, adrFiles: string[]): boolean {
  const cited = [...stripComments(sql).matchAll(/\bADR[ -]?(\d{4})\b/gi)]
    .map((m) => m[1])
    .filter((n) => n !== "0000" && n !== "0039");
  return cited.some((n) => adrFiles.some((f) => f.startsWith(`${n}-`) && f.endsWith(".md") && !f.endsWith(".es.md")));
}

// The app stores no files. The first use of Storage must come with its policies, their tests and short lived signed links (ADR 0039),
// so it fails here until whoever adds it replaces this guard with those tests
const STORAGE_USE = /\.storage\s*\.\s*(from|createBucket|updateBucket)\s*\(|\bgetPublicUrl\b|\/storage\/v1\//;
const sourceDirs = ["apps/web/src", "packages/shared/src", "packages/db/src", "packages/db/scripts"];

function filesUsingStorage(): string[] {
  const repo = join(root, "..", "..");
  return sourceDirs.flatMap((dir) =>
    readdirSync(join(repo, dir), { recursive: true, encoding: "utf8" })
      .filter((f) => /\.(ts|tsx|mjs|js)$/.test(f) && !/\.test\.tsx?$/.test(f))
      .filter((f) => STORAGE_USE.test(readFileSync(join(repo, dir, f), "utf8")))
      .map((f) => `${dir}/${f}`),
  );
}

describe("no code uses Storage yet (ADR 0039)", () => {
  it("recognizes a use of Storage and leaves the browser storage alone", () => {
    for (const code of ['supabase.storage.from("a")', "client.storage\n  .from(b)", "x.getPublicUrl(path)", '"/storage/v1/object/public/a"'])
      expect(STORAGE_USE.test(code), code).toBe(true);
    for (const code of ["window.localStorage.getItem(k)", "sessionStorage.setItem(k, v)", "navigator.storage.estimate()"]) expect(STORAGE_USE.test(code), code).toBe(false);
  });

  it("finds no use in the code", () => {
    expect(filesUsingStorage()).toEqual([]);
  });
});

describe("storage buckets guard (ADR 0039)", () => {
  it("detects a public bucket in every common form", () => {
    const bad = [
      "INSERT INTO storage.buckets (id, name, public) VALUES ('a', 'a', true);",
      'INSERT INTO "storage"."buckets" (id, name, public) VALUES (\'a\', \'a\', true);',
      "INSERT INTO storage . buckets (id, name, public) VALUES ('a', 'a', true);",
      "INSERT INTO storage.buckets (id, name, \"public\") VALUES ('a', 'a', 't');",
      "INSERT INTO storage.buckets (id, name, public) VALUES ('a', 'a', 'YES');",
      "INSERT INTO storage.buckets (id, name, public) VALUES ('a', 'a', 'on');",
      "INSERT INTO storage.buckets (id, name, public) VALUES ('a', 'a', '1');",
      "select storage.create_bucket('a', public => true);",
      "select storage.create_bucket('a', 'a', true);",
      "UPDATE storage.buckets SET public = true WHERE id = 'a';",
      "UPDATE storage.buckets SET public = 'true' WHERE id = 'a';",
      "INSERT INTO storage.buckets (id, name, public) VALUES ('a', 'a', false) ON CONFLICT (id) DO UPDATE SET public = true;",
    ];
    for (const sql of bad) expect(opensPublicBucket(sql), sql).toBe(true);
  });

  it("ignores private buckets and unrelated SQL", () => {
    const ok = [
      "INSERT INTO storage.buckets (id, name, public) VALUES ('a', 'a', false);",
      "INSERT INTO storage.buckets (id, name, public) VALUES ('a', 'a', 'f');",
      "UPDATE storage.buckets SET public = false WHERE id = 'a';",
      "CREATE POLICY p ON public.profiles FOR SELECT USING (true);",
      'CREATE POLICY p ON "public"."profiles" FOR SELECT USING (true);',
    ];
    for (const sql of ok) expect(opensPublicBucket(sql), sql).toBe(false);
  });

  it("works per statement, so a later true does not flag an earlier private bucket", () => {
    const sql = `INSERT INTO storage.buckets (id, name, public) VALUES ('a', 'a', false);
      CREATE POLICY p ON public.profiles FOR SELECT USING (true);`;
    expect(opensPublicBucket(sql)).toBe(false);
  });

  it("ignores comments when scanning", () => {
    expect(opensPublicBucket("-- INSERT INTO storage.buckets (public) VALUES (true);\nSELECT 1;")).toBe(false);
    expect(opensPublicBucket("/* UPDATE storage.buckets SET public = true; */ SELECT 1;")).toBe(false);
  });

  it("accepts only a citation of an existing ADR outside comments", () => {
    const adrs = ["0000-template.md", "0038-x.md", "0038-x.es.md", "0039-y.md", "0041-z.es.md"];
    expect(citesExistingAdr("COMMENT ON SCHEMA storage IS 'ADR 0038';", adrs)).toBe(true);
    expect(citesExistingAdr("-- ADR 0038", adrs)).toBe(false);
    expect(citesExistingAdr("/* ADR 0038 */", adrs)).toBe(false);
    expect(citesExistingAdr("'ADR 0099'", adrs)).toBe(false);
    expect(citesExistingAdr("'ADR 0039'", adrs)).toBe(false);
    expect(citesExistingAdr("'ADR 0000'", adrs)).toBe(false);
    expect(citesExistingAdr("'ADR 0041'", adrs)).toBe(false);
    expect(citesExistingAdr("", adrs)).toBe(false);
  });

  it("fails loudly when a folder it needs is missing", () => {
    expect(existsSync(migrationsDir), `missing ${migrationsDir}`).toBe(true);
    expect(existsSync(adrDir), `missing ${adrDir}`).toBe(true);
  });

  it("no migration creates a public bucket without an ADR", () => {
    expect(existsSync(migrationsDir) && existsSync(adrDir)).toBe(true);
    const adrFiles = readdirSync(adrDir);
    const offenders = readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .filter((f) => {
        const sql = readFileSync(join(migrationsDir, f), "utf8");
        return opensPublicBucket(sql) && !citesExistingAdr(sql, adrFiles);
      });
    expect(offenders).toEqual([]);
  });
});
