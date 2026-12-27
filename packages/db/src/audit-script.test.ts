import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { formatRows, judgeBuckets, judgeMigrations, readBuckets, selectOnly, summarize } from "../scripts/audit-common.mjs";
import { createTestDb } from "./testing/pglite";

// Tests for scripts/audit.mjs and its helpers (issue 151, docs/catalog-audit.md). The script itself needs a real database and the
// owner runs it. Here the pure parts are tested, and the statement it sends runs on the PGlite shim.

const scripts = join(import.meta.dirname, "..", "scripts");
const catalogText = readFileSync(join(scripts, "audit-catalog.sql"), "utf8");
const journal = JSON.parse(readFileSync(join(import.meta.dirname, "..", "drizzle", "meta", "_journal.json"), "utf8"));
const applied = journal.entries.map((entry: { when: number }) => ({ created_at: String(entry.when) }));

describe("selectOnly", () => {
  it("leaves the one SELECT of the catalog audit, with no transaction control", () => {
    const text = selectOnly(catalogText) as string;
    expect(text).not.toMatch(/\bBEGIN\b|\bROLLBACK\b|SET LOCAL/);
    expect(text).toMatch(/^WITH/);
  });
  it("refuses a file that lost a transaction line or gained a statement", () => {
    expect(() => selectOnly(catalogText.replace("ROLLBACK;", ""))).toThrow(/four transaction lines/);
    expect(() => selectOnly(`${catalogText}\nDELETE FROM x;`)).toThrow();
  });
  describe("on the shim", () => {
    let db: PGlite;
    beforeAll(async () => {
      db = await createTestDb();
    }, 60000);
    afterAll(async () => {
      await db.close();
    });
    it("runs inside a read only transaction and returns check_id, status and detail", async () => {
      await db.exec("BEGIN READ ONLY");
      const result = await db.query<{ check_id: string; status: string; detail: string }>(selectOnly(catalogText));
      await db.exec("ROLLBACK");
      expect(result.rows.length).toBeGreaterThan(20);
      expect(Object.keys(result.rows[0] ?? {}).sort()).toEqual(["check_id", "detail", "status"]);
      expect(result.rows.find((row) => row.check_id === "a0_scope_floor")?.status).toBe("pass");
    });
  });
});

describe("judgeMigrations", () => {
  it("passes when every migration of the repository is recorded", () => {
    const row = judgeMigrations(journal, applied);
    expect(row).toMatchObject({ check_id: "m_migrations_applied", status: "pass" });
    expect(row.detail).toContain(`repository ${journal.entries.length}, database ${journal.entries.length}, missing 0`);
  });
  it("fails and names the migrations that are missing, the case of 0049 deployed before it was applied", () => {
    const row = judgeMigrations(journal, applied.slice(0, -2));
    expect(row.status).toBe("fail");
    expect(row.detail).toContain("missing 2");
    expect(row.detail).toContain(journal.entries.at(-1).tag);
  });
  it("only informs when the database has a migration the repository does not know", () => {
    const row = judgeMigrations(journal, [...applied, { created_at: "1" }]);
    expect(row.status).toBe("pass");
    expect(row.detail).toContain("unknown to the repository 1");
  });
  it("fails on an empty journal, so a wrong file cannot pass", () => {
    expect(judgeMigrations({ entries: [] }, []).status).toBe("fail");
    expect(judgeMigrations(undefined, []).status).toBe("fail");
  });
  it("reads a bigint column that arrives as text or as a number", () => {
    const row = judgeMigrations(journal, journal.entries.map((entry: { when: number }, i: number) => ({ created_at: i % 2 ? entry.when : String(entry.when) })));
    expect(row.status).toBe("pass");
  });
});

describe("storage buckets of the real project", () => {
  const readable = { present: true, allowed: true, hidden: false };
  it("passes with no bucket or only private ones, and no object policy", () => {
    expect(judgeBuckets(readable, [], [])).toMatchObject({ status: "pass", detail: "buckets 0, public 0, object policies 0" });
    expect(judgeBuckets(readable, [{ id: "a", public: false }], []).status).toBe("pass");
  });
  it("fails on a public bucket, or on one with no value", () => {
    const row = judgeBuckets(readable, [{ id: "a", public: false }, { id: "photos", public: true }, { id: "x|y", public: null }], []);
    expect(row).toMatchObject({ status: "fail", detail: "buckets 3, public 2 (photos, x?y), object policies 0" });
  });
  it("fails on a policy of storage.objects, also with every bucket private", () => {
    const row = judgeBuckets(readable, [{ id: "a", public: false }], [{ policyname: "read all" }]);
    expect(row).toMatchObject({ status: "fail", detail: "buckets 1, public 0, object policies 1 (read all)" });
  });
  it("fails when it cannot see the buckets", () => {
    for (const table of [undefined, { present: false, allowed: false, hidden: null }, { present: true, allowed: false, hidden: false }, { present: true, allowed: true, hidden: true }])
      expect(judgeBuckets(table, [], []).status).toBe("fail");
  });
  it("reads them from a real catalog, and reports a role without rights instead of breaking the audit", async () => {
    const db = await createTestDb({ migrate: false });
    const sql = async (strings: TemplateStringsArray) => (await db.query<object>(strings.join(""))).rows;
    const asUser = async (setup: string) => {
      await db.exec(setup);
      await db.exec("BEGIN READ ONLY; SET LOCAL ROLE authenticated");
      const row = await readBuckets(sql);
      // The transaction is still usable, so the other checks of the audit still run
      await db.query("SELECT 1");
      await db.exec("ROLLBACK");
      return row.detail;
    };
    try {
      expect((await readBuckets(sql)).status).toBe("fail");
      await db.exec("CREATE SCHEMA storage; CREATE TABLE storage.buckets (id text PRIMARY KEY, public boolean DEFAULT false); CREATE TABLE storage.objects (id int)");
      expect(await readBuckets(sql)).toMatchObject({ status: "pass" });
      await db.exec("INSERT INTO storage.buckets VALUES ('photos', true); CREATE POLICY everyone ON storage.objects FOR SELECT USING (true)");
      expect(await readBuckets(sql)).toMatchObject({ status: "fail", detail: "buckets 1, public 1 (photos), object policies 1 (everyone)" });
      expect(await asUser("SELECT 1")).toContain("no right");
      expect(await asUser("GRANT USAGE ON SCHEMA storage TO authenticated")).toContain("no right");
      expect(await asUser("GRANT SELECT ON storage.buckets TO authenticated; ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY")).toContain("hides");
    } finally {
      await db.close();
    }
  });
});

describe("formatRows and summarize", () => {
  const rows = [
    { check_id: "a0_scope_floor", status: "pass", detail: "tables of ours: 34" },
    { check_id: "d_rls_enabled", status: "fail", detail: "table_x" },
    { check_id: "z_info_scope", status: "info", detail: "ours_tables=34" },
  ];
  it("prints only the id and the status unless the detail is asked for", () => {
    expect(formatRows(rows)).toEqual(["a0_scope_floor|pass", "d_rls_enabled|fail", "z_info_scope|info"]);
    expect(formatRows(rows, true)[1]).toBe("d_rls_enabled|fail|table_x");
  });
  it("counts the passes, lists the failures and flags a failed scope floor", () => {
    expect(summarize(rows)).toEqual({ failed: ["d_rls_enabled"], passed: 1, floorFailed: false });
    expect(summarize([{ check_id: "a0_scope_floor", status: "fail", detail: "" }]).floorFailed).toBe(true);
  });
});

describe("audit.mjs", () => {
  const script = readFileSync(join(scripts, "audit.mjs"), "utf8");
  it("opens a read only transaction, always rolls it back and never prints the URL", () => {
    expect(script).toContain('.begin("read only"');
    expect(script).toContain("throw ROLLBACK");
    expect(script).not.toMatch(/console\.\w+\([^)]*process\.env/);
  });
  it("reads no table of the application", () => {
    expect(script).not.toMatch(/from\s+(public|app|auth)\./i);
  });
  it("has the two package scripts and only the dev and qae targets", () => {
    const pkg = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8"));
    expect(pkg.scripts["db:audit:dev"]).toBe("node --env-file=.env.dev.local scripts/audit.mjs dev");
    expect(pkg.scripts["db:audit:qae"]).toBe("node --env-file=.env.qae.local scripts/audit.mjs qae");
  });
});
