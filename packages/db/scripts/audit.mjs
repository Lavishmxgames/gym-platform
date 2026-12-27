/* global console, process */
// Read only audit of a real database (issue 151, docs/catalog-audit.md). The owner runs it, no agent does, and it does not run in CI.
//   pnpm --filter @gym/db db:audit:dev [-- --detail]
//   pnpm --filter @gym/db db:audit:qae [-- --detail]
// It does three things in one read only transaction that ends in a rollback:
//   1. m_migrations_applied: the migrations of drizzle/meta/_journal.json against drizzle.__drizzle_migrations. A missing one fails.
//      This is the check that would have caught the attempt limit code deployed before its migration (0049).
//   2. n_storage_buckets_private: no bucket of Supabase Storage is public and storage.objects has no policy (ADR 0039, issue 40).
//   3. the catalog checks of scripts/audit-catalog.sql, the same statement the owner can run with psql.
// Output: one line per check as `check_id|status`. With --detail a third column holds counts and object names, never row data.
// It never reads a table of the application. It never prints the URL or the password. The exit code is 1 when any check fails.
// Credentials: DATABASE_URL of the target, from the env file of the owner (see db:migrate:dev). The URL must name the project of the target.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { checkBackupDatabaseUrl, TARGETS } from "./backup-common.mjs";
import { formatRows, judgeMigrations, readBuckets, selectOnly, summarize } from "./audit-common.mjs";
import { supabaseTls } from "./tls.mjs";

const stop = (message) => {
  console.error(`audit: ${message}`);
  process.exit(1);
};

const args = process.argv.slice(2);
const target = args[0];
if (!TARGETS[target]) stop("usage: audit.mjs <dev|qae> [--detail]");
for (const arg of args.slice(1)) if (arg !== "--detail") stop(`unknown argument ${arg}`);
const withDetail = args.includes("--detail");

const urlCheck = checkBackupDatabaseUrl(process.env.DATABASE_URL, target);
if (!urlCheck.ok) stop(`refused: ${urlCheck.reason}`);

const root = join(import.meta.dirname, "..");
const journal = JSON.parse(readFileSync(join(root, "drizzle", "meta", "_journal.json"), "utf8"));
const catalogSql = selectOnly(readFileSync(join(root, "scripts", "audit-catalog.sql"), "utf8"));

const ROLLBACK = Symbol("rollback");
const sql = postgres(process.env.DATABASE_URL, { max: 1, connect_timeout: 30, ssl: supabaseTls(), onnotice: () => {} });
let rows = [];
try {
  await sql
    .begin("read only", async (tx) => {
      await tx`set local statement_timeout = '30s'`;
      const [table] = await tx`select to_regclass('drizzle.__drizzle_migrations') is not null as present`;
      const applied = table.present ? await tx`select created_at from drizzle.__drizzle_migrations` : [];
      const migrations = table.present ? judgeMigrations(journal, applied) : { check_id: "m_migrations_applied", status: "fail", detail: "the table drizzle.__drizzle_migrations does not exist" };
      const buckets = await readBuckets(tx);
      const catalog = await tx.unsafe(catalogSql);
      rows = [migrations, buckets, ...catalog.map((row) => ({ check_id: row.check_id, status: row.status, detail: row.detail }))];
      throw ROLLBACK;
    })
    .catch((error) => {
      if (error !== ROLLBACK) throw error;
    });
} catch (error) {
  // The message of a connection error can hold the host, never print it. The code is enough to act on
  stop(`could not run (${error?.code ?? error?.name ?? "error"}). Check the URL, port 5432 and the password`);
} finally {
  await sql.end({ timeout: 5 });
}

for (const line of formatRows(rows, withDetail)) console.log(line);
const { failed, passed, floorFailed } = summarize(rows);
console.error(`audit ${target}: ${passed} pass, ${failed.length} fail${failed.length ? ` (${failed.join(", ")})` : ""}`);
if (floorFailed) console.error("audit: a0_scope_floor failed, this may not be the database you meant. Stop and check DATABASE_URL");
process.exit(failed.length ? 1 : 0);
