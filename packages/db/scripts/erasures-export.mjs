/* global console, process */
// Writes the erasure log next to the backups (docs/backups.md, ADR 0042). Read only, it changes nothing in the database.
//   pnpm --filter @gym/db db:erasures:export:dev [-- --out <folder>] [--dry-run]
//   pnpm --filter @gym/db db:erasures:export:qae [-- --out <folder>] [--dry-run]
//   add --expire to also remove the lines older than 180 days from erasures.log (the monthly step of docs/backups.md)
// Run it on the LIVE project right after every backup (or right before), so the log lives outside the database and survives a restore.
// What it does: reads public.erasure_tombstones (the opaque id and the date, nothing else) and merges the rows into <folder>/erasures.log, one
// line per account, `<uuid> <ISO date time>`. It only adds and refreshes lines, it never removes one: a line leaves the file by hand, when
// no backup older than its date exists. The file is owner only (mode 600, folder 700 on POSIX systems, the profile ACL on Windows).
// Safe by default: --dry-run reads and counts and writes nothing. It prints counts only, never an id, never the URL or the password.
// Credentials: DATABASE_URL of the target, from the env file of the owner (see db:backup:dev). The URL must name the project of the target.
// The output folder may not be inside the repository or in any git repository.
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import postgres from "postgres";
import { checkBackupDatabaseUrl, checkOutputDir, TARGETS } from "./backup-common.mjs";
import { readdirSync } from "node:fs";
import { exportErasureLog, findOldBackups, LOG_RETENTION_DAYS, MAX_BACKUP_AGE_DAYS } from "./erasure-log.mjs";
import { supabaseTls } from "./tls.mjs";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");
const stop = (message) => {
  console.error(`erasures-export: ${message}`);
  process.exit(1);
};

const args = process.argv.slice(2);
const target = args[0];
if (!TARGETS[target]) stop("usage: erasures-export.mjs <dev|qae> [--out <folder>] [--dry-run] [--expire] [--keep-invalid]");
const known = new Set(["--out", "--dry-run", "--expire", "--keep-invalid"]);
const outFlag = args.indexOf("--out");
for (const [i, arg] of args.entries()) {
  if (i === 0 || args[i - 1] === "--out") continue;
  if (!known.has(arg)) stop(`unknown argument ${arg}`);
}
if (outFlag !== -1 && !args[outFlag + 1]) stop("--out needs a folder");
const dryRun = args.includes("--dry-run");
const expire = args.includes("--expire");
const keepInvalid = args.includes("--keep-invalid");

const urlText = process.env.DATABASE_URL;
const urlCheck = checkBackupDatabaseUrl(urlText, target);
if (!urlCheck.ok) stop(`refused: ${urlCheck.reason}`);

const dir = resolve(outFlag !== -1 ? args[outFlag + 1] : join(process.env.USERPROFILE || homedir(), "Backups", "gym"));
const dirCheck = checkOutputDir(dir, REPO_ROOT);
if (!dirCheck.ok) stop(`refused: ${dirCheck.reason}`);

const sql = postgres(urlText, { max: 1, connect_timeout: 30, ssl: supabaseTls(), onnotice: () => {} });
try {
  const result = await exportErasureLog({
    dir,
    dryRun,
    expire,
    keepInvalid,
    fetchRows: () =>
      sql.begin("read only", async (tx) => {
        // Only admins pass the policy through the API. The role of the URL must own the table or bypass row level security, or the read would be empty and look fine
        const [role] = await tx`select (r.rolbypassrls or r.rolsuper or coalesce((select c.relowner = r.oid from pg_class c where c.oid = to_regclass('public.erasure_tombstones')), false)) as ok from pg_roles r where r.rolname = current_user`;
        if (!role?.ok) throw Object.assign(new Error("role"), { gym: "the role of DATABASE_URL neither owns the table nor bypasses row level security, the read would be empty. Use the owner role (postgres)" });
        const [table] = await tx`select to_regclass('public.erasure_tombstones') is not null as present`;
        if (!table?.present) throw Object.assign(new Error("table"), { gym: "public.erasure_tombstones does not exist: migration 0048 is not applied on this project" });
        return tx`select user_id::text as user_id, erased_at from public.erasure_tombstones order by erased_at, user_id`;
      }),
  });
  console.log(`target:        ${target}`);
  console.log(`in database:   ${result.fromDatabase}`);
  console.log(`already there: ${result.inFile}`);
  console.log(`added:         ${result.added}`);
  if (expire) console.log(`expired:       ${result.expired} line(s) older than ${LOG_RETENTION_DAYS} days ${dryRun ? "would be removed" : "were removed"}`);
  console.log(`lines now:     ${result.total}`);
  // The rule of docs/backups.md: a backup file is at most MAX_BACKUP_AGE_DAYS old. Names only, nothing is deleted here
  let old = [];
  try {
    old = findOldBackups(readdirSync(dir));
  } catch {
    // the folder may not hold backups yet
  }
  if (old.length > 0) console.log(`warning:       ${old.length} backup file(s) are older than ${MAX_BACKUP_AGE_DAYS} days. Delete them, or do not restore them (docs/backups.md, retention rule)`);
  if (result.keptInvalid > 0) console.log(`kept as is:    ${result.keptInvalid} line(s) of the old file are not valid and were copied unchanged at the end. Fix them by hand`);
  if (result.skippedRows > 0) console.log(`skipped:       ${result.skippedRows} row(s) of the database had a bad id or date`);
  console.log(dryRun ? "dry run: nothing was written, run again without --dry-run to write erasures.log" : "written:       erasures.log (owner only), the old file is in erasures.log.bak");
} catch (error) {
  // Only our own message or the error code. The text of a driver error may name the host
  stop(error?.gym ?? `failed (${typeof error?.code === "string" ? error.code : "error"}). Nothing was written`);
} finally {
  await sql.end({ timeout: 5 });
}
