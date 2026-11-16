/* global console, process */
// Proves that a backup can be opened: "a backup that was never tested is not a backup" (docs/backups.md, ADR 0031).
//   pnpm --filter @gym/db db:backup:verify -- <file>
// It asks for the passphrase with no echo, decrypts with gpg into a pipe and lists the archive with `pg_restore --list` reading that pipe.
// No plaintext is written to disk. It prints only the number of entries and the names of the tables of the schema public, never data.
// It fails (exit 1) on a wrong passphrase, a truncated or corrupted file, or an archive that pg_restore cannot read.
// The target for BACKUP_TEST_PASSPHRASE_FILE comes from the file name (gym-qae-...), so the variable is refused for a dev backup. That
// guard protects against mistakes, not against someone who renames a file: the variable is for the QAE rehearsal only.
import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import { GPG_FLAGS, checkTestVarForTarget, childEnv, fail, findGpg, findPgTool, obtainPassphrase, parseRestoreList, targetOfFileName } from "./backup-common.mjs";
import { runDecryptPipeline } from "./backup-pipeline.mjs";

const file = process.argv.slice(2).find((a) => a !== "--");
if (!file) fail("usage: verify.mjs <file.dump.gpg>");
const path = resolve(file);
if (!existsSync(path)) fail("the file does not exist");
const target = targetOfFileName(basename(path));
const testVar = checkTestVarForTarget(process.env, target);
if (!testVar.ok) fail(`refused: ${testVar.reason}`);

const gpg = findGpg();
const pgRestore = findPgTool("pg_restore");

let passphrase;
try {
  passphrase = await obtainPassphrase({ target: target ?? "dev", confirm: false });
} catch (error) {
  fail(error.message);
}

// gpg is drained to the end even if pg_restore stops after the table of contents: only a gpg that ends with exit 0 proves that the whole
// file is intact (a truncated or altered file fails its integrity check at the end of the stream)
const result = await runDecryptPipeline({
  gpg: { cmd: gpg, args: ["--decrypt", ...GPG_FLAGS, path], env: childEnv(process.env) },
  consumer: { cmd: pgRestore, args: ["--list"], env: childEnv(process.env) },
  passphrase,
});
const gpgEnd = { code: result.gpgCode };
const listEnd = { code: result.consumerCode };
const listOut = result.out;
const listErr = result.consumerErr;
const gpgErr = result.gpgErr;
const summary = parseRestoreList(listOut, "public");
const problems = [];
if (gpgEnd.code !== 0) problems.push(`gpg could not decrypt the file (exit ${gpgEnd.code}): wrong passphrase, or the file is truncated or damaged`);
if (listEnd.code !== 0) problems.push(`pg_restore could not read the archive (exit ${listEnd.code}): ${listErr.trim().split("\n").slice(-2).join(" ")}`);
if (summary.declared !== null && summary.declared !== summary.entries) problems.push(`the archive declares ${summary.declared} entries and holds ${summary.entries}`);
if (problems.length === 0 && (summary.entries === 0 || summary.tables.length === 0)) problems.push("the archive has no tables in the public schema");
if (problems.length > 0) {
  for (const problem of problems) console.error(`verify: FAILED, ${problem}`);
  if (gpgEnd.code !== 0 && gpgErr.trim()) console.error(`verify: gpg says: ${gpgErr.trim().split("\n").slice(-2).join(" ")}`);
  process.exit(1);
}

console.log(`verify: OK, ${summary.entries} entries in the table of contents`);
console.log(`tables in public (${summary.tables.length}): ${summary.tables.join(", ")}`);
