/* global console, process */
// Encrypted local backup of a Supabase database (docs/backups.md, ADR 0031). The Free plan has no backups we can download, so this is ours.
//   pnpm --filter @gym/db db:backup:dev      (gym-dev, real pilot data, typed by the owner in a terminal)
//   pnpm --filter @gym/db db:backup:qae      (gym-QAE, disposable test data)
//   add  -- --out <folder>  to change the folder. Default: %USERPROFILE%/Backups/gym (HOME/Backups/gym elsewhere)
//
// What is saved: the schemas app, public, auth and drizzle, in pg_dump custom format (-Fc, restorable with pg_restore, table by table).
//   * public: all our tables, functions, triggers, row level security policies and grants (the 34 tables of the app)
//   * app: our helper functions and types used by the policies
//   * auth: the accounts (users, identities, sessions...), without them the user_id of every row points to nothing
//   * drizzle: the table of applied migrations, so a restored project knows where it is
// What is NOT saved, on purpose: storage (buckets and file metadata, we store no files yet), realtime, vault, graphql, graphql_public,
//   extensions, pgbouncer and the roles. They are Supabase internals that a new project already creates by itself, and restoring them
//   over another project's copy breaks it. Project settings (auth providers, SMTP, CAPTCHA, API keys) are not in the database either.
// Flags: --no-owner, because the roles that own objects (supabase_admin and others) are not the same in another project. NO --no-privileges:
//   the grants and revokes of our migrations are part of the security model, a restore without them would fall back to the defaults.
// Nothing readable touches the disk: pg_dump writes to a pipe, gpg (symmetric AES256) reads that pipe and writes the encrypted file,
//   first as <name>.partial and renamed only when both tools ended well. A failure, Ctrl+C or a dying child deletes the partial file.
//   An orphan .partial (a power cut) is NOT a backup: never rename it, delete it.
// Secrets: the database password reaches pg_dump only through the PG* environment variables of that one child process (the same choice
//   as the libpq docs: unlike argv, the environment of a process is not listed to other users, and it is not in a file). The
//   passphrase is typed with no echo, asked twice, and reaches gpg only through its stdin pipe (--passphrase-fd 0: the first line is the
//   passphrase, the rest is the dump; descriptor 3 does not work with the gpg of Git for Windows). Never argv, environment or a file. The buffers are zeroed after use (JavaScript cannot promise more than that).
// BACKUP_TEST_PASSPHRASE_FILE exists only for the rehearsal on gym-QAE and is refused for dev.
import { createHash } from "node:crypto";
import { chmodSync, createReadStream, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import {
  BACKUP_SCHEMAS,
  GPG_FLAGS,
  TARGETS,
  buildBackupFileName,
  checkBackupDatabaseUrl,
  checkOutputDir,
  checkTestVarForTarget,
  childEnv,
  cloudFolderHint,
  fail,
  findGpg,
  findPgTool,
  obtainPassphrase,
  pgEnvFromUrl,
  redact,
} from "./backup-common.mjs";
import { runEncryptPipeline } from "./backup-pipeline.mjs";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");
const args = process.argv.slice(2);
const target = args[0];
if (!TARGETS[target]) fail("usage: backup.mjs <dev|qae> [--out <folder>]");
const outFlag = args.indexOf("--out");
if (outFlag !== -1 && !args[outFlag + 1]) fail("--out needs a folder");

const testVar = checkTestVarForTarget(process.env, target);
if (!testVar.ok) fail(`refused: ${testVar.reason}`);

const urlText = process.env.DATABASE_URL;
const urlCheck = checkBackupDatabaseUrl(urlText, target);
if (!urlCheck.ok) fail(`refused: ${urlCheck.reason}`);

const outDir = resolve(outFlag !== -1 ? args[outFlag + 1] : join(process.env.USERPROFILE || homedir(), "Backups", "gym"));
const dirCheck = checkOutputDir(outDir, REPO_ROOT);
if (!dirCheck.ok) fail(`refused: ${dirCheck.reason}`);

const cloud = cloudFolderHint(outDir);
if (cloud) console.error(`backup: warning, the output folder looks like a synced folder (${cloud}). Prefer a local folder, see docs/backups.md`);

const pgDump = findPgTool("pg_dump");
const gpg = findGpg();
const pgEnv = pgEnvFromUrl(urlText);

let passphrase;
try {
  passphrase = await obtainPassphrase({ target, confirm: true });
} catch (error) {
  fail(error.message);
}

// Only the owner opens the folder and the file on systems with POSIX modes (on Windows the profile ACL applies, a no-op there)
mkdirSync(outDir, { recursive: true, mode: 0o700 });
const fileName = buildBackupFileName(target);
const finalPath = join(outDir, fileName);
const partialPath = `${finalPath}.partial`;
if (existsSync(finalPath) || existsSync(partialPath)) {
  passphrase.fill(0);
  fail("the output file already exists, wait one second and run again");
}

// The encrypted file is created by gpg, so no other user may read it even for a moment
process.umask(0o077);
const dumpArgs = ["-Fc", "--no-owner", ...BACKUP_SCHEMAS.flatMap((schema) => ["--schema", schema])];
// -Fc already compresses, so gpg does not compress again. Both children get a whitelist of variables, not the whole environment
const result = await runEncryptPipeline({
  producer: { cmd: pgDump, args: dumpArgs, env: childEnv(process.env, { ...pgEnv, PGCONNECT_TIMEOUT: "30" }) },
  gpg: { cmd: gpg, args: ["--symmetric", "--cipher-algo", "AES256", "--compress-algo", "none", ...GPG_FLAGS, "--output", partialPath], env: childEnv(process.env) },
  partialPath,
  passphrase,
});

if (!result.ok) {
  if (result.producerCode !== 0) console.error(`backup: pg_dump failed (exit ${result.producerCode}). ${redact(result.producerErr, pgEnv)}`);
  if (result.gpgCode !== 0) console.error(`backup: gpg failed (exit ${result.gpgCode}). ${redact(result.gpgErr, pgEnv)}`);
  console.error("backup: the partial file was deleted");
  process.exit(1);
}
renameSync(partialPath, finalPath);
chmodSync(finalPath, 0o600);
const hash = createHash("sha256");
for await (const chunk of createReadStream(finalPath)) hash.update(chunk);
console.log(`file:   ${fileName}`);
console.log(`bytes:  ${statSync(finalPath).size}`);
console.log(`sha256: ${hash.digest("hex")}`);
