/* global console, process */
// Proves that a backup can be RESTORED, not only opened (issue 312, docs/backups.md). It restores into a throwaway PostgreSQL of this
// machine, counts the rows of each table, and deletes everything at the end.
//   pnpm --filter @gym/db db:restore:check -- <file>              judges the copy alone
//   pnpm --filter @gym/db db:restore:check -- <file> --compare    also compares with the source (dev or qae, from the file name)
// * Only --compare is accepted as an option
// * The cluster lives in /dev/shm (memory), in a folder only this user can open, with NO network port: only a Unix socket in that folder.
//   Its log goes to /dev/null. It is stopped and deleted at the end, also after a failure, Ctrl+C or Ctrl+\. A kill -9 leaves it until the restart
//   of the machine: the next run says so. Memory can be swapped to disk, so disk encryption still matters
// * gpg decrypts into the pipe of pg_restore. No plaintext dump is written
// * It prints names and counts only. Errors of pg_restore are cut to their first line, with unknown quoted text hidden
// * --compare reads the source in one READ ONLY transaction. It writes nothing there
// Linux only. The other steps of a real recovery (a new Supabase project) are in docs/backups.md and are not covered here
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import postgres from "postgres";
import { GPG_FLAGS, checkBackupDatabaseUrl, checkTestVarForTarget, childEnv, fail, findGpg, findPgTool, obtainPassphrase, targetOfFileName } from "./backup-common.mjs";
import { runDecryptPipeline } from "./backup-pipeline.mjs";
import { SUPABASE_ROLES, judgeRestore, parseRestoreArgs, parseRestoreErrors } from "./restore-common.mjs";
import { readSummary } from "./restore-summary.mjs";
import { supabaseTls } from "./tls.mjs";

const MEMORY = "/dev/shm";
const PREFIX = "gym-restore-";
const PORT = 5499;

const parsed = parseRestoreArgs(process.argv.slice(2));
if (!parsed) fail("usage: restore-check.mjs <file.dump.gpg> [--compare]");
const { file, compare } = parsed;
const path = resolve(file);
if (!existsSync(path)) fail("the file does not exist");
if (process.platform !== "linux" || !existsSync(MEMORY)) fail("this check needs Linux with /dev/shm, see docs/backups.md");
const target = targetOfFileName(basename(path));
if (!target) fail("the name of the file is not gym-<dev|qae>-<date>.dump.gpg");
const testVar = checkTestVarForTarget(process.env, target);
if (!testVar.ok) fail(`refused: ${testVar.reason}`);

let sourceUrl;
if (compare) {
  const envFile = join(import.meta.dirname, "..", `.env.${target}.local`);
  if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
  sourceUrl = process.env.DATABASE_URL;
  const check = checkBackupDatabaseUrl(sourceUrl, target);
  if (!check.ok) fail(`refused: ${check.reason}`);
}

const initdb = findPgTool("initdb");
const pgCtl = findPgTool("pg_ctl");
const pgRestore = findPgTool("pg_restore");
const gpg = findGpg();
const env = childEnv(process.env);

const leftovers = readdirSync(MEMORY).filter((name) => name.startsWith(PREFIX));
if (leftovers.length > 0) console.error(`restore: warning, an earlier copy may still be in ${MEMORY}: ${leftovers.join(", ")}. If no other check is running, stop its server and delete it`);

let passphrase;
try {
  passphrase = await obtainPassphrase({ target, confirm: false });
} catch (error) {
  fail(error.message);
}

const dir = mkdtempSync(join(MEMORY, PREFIX));
const data = join(dir, "data");
let cleaned = false;
function cleanUp() {
  if (cleaned) return;
  cleaned = true;
  // pg_ctl status: 0 a server is running, 3 none is, 4 there is no data folder yet. Detached, so a second Ctrl+C of the terminal does not
  // reach these two, and tried again when one of them is cut short all the same
  const options = { env, stdio: "ignore", detached: true };
  let status = null;
  for (let attempt = 0; attempt < 3 && status !== 3 && status !== 4; attempt += 1) {
    spawnSync(pgCtl, ["-D", data, "-m", "immediate", "-w", "stop"], options);
    status = spawnSync(pgCtl, ["-D", data, "status"], options).status;
  }
  if (status !== 3 && status !== 4) {
    // The folder stays, it holds what is needed to stop the server by hand
    console.error(`restore: WARNING, the local server may still hold the copy. Run: ${pgCtl} -D ${data} -m immediate stop, then delete ${dir}`);
    return;
  }
  rmSync(dir, { recursive: true, force: true });
}
process.on("exit", cleanUp);
for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129], ["SIGQUIT", 131]]) {
  process.on(signal, () => {
    cleanUp();
    process.exit(code);
  });
}

function run(cmd, runArgs, what) {
  const done = spawnSync(cmd, runArgs, { env, stdio: "ignore" });
  if (done.status !== 0) throw new Error(`${what} failed (exit ${done.status})`);
}

const local = (database) => postgres({ host: dir, port: PORT, user: "postgres", database, max: 1, onnotice: () => {} });

let failed = true;
try {
  run(initdb, ["-D", data, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C.UTF-8", "--no-instructions"], "initdb");
  const options = `-p ${PORT} -c listen_addresses='' -c unix_socket_directories='${dir}' -c log_min_messages=panic -c log_min_error_statement=panic`;
  run(pgCtl, ["-D", data, "-o", options, "-l", "/dev/null", "-w", "start"], "the start of the local server");

  const admin = local("postgres");
  for (const role of SUPABASE_ROLES) await admin.unsafe(`CREATE ROLE ${role} NOLOGIN${role === "service_role" ? " BYPASSRLS" : ""}`);
  await admin.unsafe("CREATE DATABASE restore");
  await admin.end({ timeout: 5 });

  const prepare = local("restore");
  // The dump brings its own public schema. Supabase keeps the extensions in a schema of their own, which is not part of the backup
  await prepare.unsafe(`
    DROP SCHEMA public;
    CREATE SCHEMA extensions;
    CREATE EXTENSION pgcrypto SCHEMA extensions;
    CREATE EXTENSION "uuid-ossp" SCHEMA extensions;
    GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;`);
  await prepare.end({ timeout: 5 });

  const result = await runDecryptPipeline({
    gpg: { cmd: gpg, args: ["--decrypt", ...GPG_FLAGS, path], env },
    consumer: { cmd: pgRestore, args: ["--no-owner", "--dbname", "restore"], env: childEnv(process.env, { PGHOST: dir, PGPORT: String(PORT), PGUSER: "postgres" }) },
    passphrase,
    errLines: 100000,
  });
  if (result.gpgCode !== 0) throw new Error(`gpg could not decrypt the file (exit ${result.gpgCode}): wrong passphrase, or the file is truncated or damaged`);
  const errors = parseRestoreErrors(result.consumerErr);
  for (const { message, count } of errors) console.error(`restore: pg_restore error (${count}x): ${message}`);

  const copy = local("restore");
  const restored = await readSummary(copy);
  await copy.end({ timeout: 5 });

  let source = null;
  if (compare) {
    const remote = postgres(sourceUrl, { max: 1, ssl: supabaseTls(), connect_timeout: 30, onnotice: () => {} });
    try {
      source = await remote.begin("isolation level repeatable read read only", (tx) => readSummary(tx));
    } finally {
      await remote.end({ timeout: 5 });
    }
  }

  const { problems, notes, compared } = judgeRestore(restored, source);
  if (result.consumerCode !== 0) problems.unshift(`pg_restore ended with exit ${result.consumerCode}`);

  console.log(compare ? "table | source | copy" : "table | copy");
  for (const [name, rows] of Object.entries(restored.tables)) console.log(compare ? `${name} | ${source.tables[name] ?? "-"} | ${rows}` : `${name} | ${rows}`);
  for (const [name, value] of Object.entries(restored.facts)) console.log(compare ? `${name} | ${source.facts[name]} | ${value}` : `${name} | ${value}`);
  for (const note of notes) console.log(`restore: note, ${note}`);
  for (const problem of problems) console.error(`restore: FAILED, ${problem}`);
  failed = problems.length > 0;
  const total = Object.keys(restored.tables).length;
  if (!failed) console.log(compare ? `restore: OK, ${total} tables restored, ${compared} compared with gym-${target} without a blocking difference` : `restore: OK, ${total} tables restored`);
} catch (error) {
  // The message of a driver error can quote a value: only its code is shown for those
  console.error(`restore: FAILED, ${error.code ? `database error ${error.code}` : error.message}`);
} finally {
  passphrase.fill(0);
  cleanUp();
  const left = existsSync(dir);
  // A copy that stayed behind is a failure, also after a good comparison
  if (left) failed = true;
  console.log(left ? `restore: WARNING, delete ${dir} by hand` : "restore: the local copy was deleted");
}
process.exit(failed ? 1 : 0);
