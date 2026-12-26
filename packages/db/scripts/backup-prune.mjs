/* global console, process */
// Lists the old backup files and, only with --apply, deletes them (docs/ransomware.md). Safe by default: without --apply nothing is deleted.
//   pnpm --filter @gym/db db:backup:prune -- <folder> [--keep N] [--apply]
// Keeps the newest N files of each target (dev and qae), N is 3 or more. Touches only files named exactly gym-<dev|qae>-<UTC stamp>.dump.gpg.
// A name with a future time stamp is ignored. Run db:backup:verify on the newest file before --apply: this script counts names, not validity.
// A .partial file, a folder, a link or any other name is never deleted. It prints file names only. It reads no credentials and opens no file.
import { lstatSync, readdirSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { MIN_KEEP, fail, planRetention } from "./backup-common.mjs";

const args = process.argv.slice(2);
const dirArg = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--keep");
if (!dirArg) fail("usage: backup-prune.mjs <folder> [--keep N] [--apply]");
const keepFlag = args.indexOf("--keep");
const keep = keepFlag === -1 ? MIN_KEEP : Number(args[keepFlag + 1]);
const apply = args.includes("--apply");

const dir = resolve(dirArg);
let names;
try {
  names = readdirSync(dir).filter((name) => lstatSync(join(dir, name)).isFile());
} catch {
  fail("cannot read the folder");
}
const plan = planRetention(names, keep);
if (!plan.ok) fail(`refused: ${plan.reason}`);

for (const name of plan.keep) console.log(`keep:   ${name}`);
for (const name of plan.remove) console.log(`${apply ? "delete" : "would delete"}: ${name}`);
for (const name of plan.ignored) console.log(`ignored: ${name}`);
if (apply) for (const name of plan.remove) unlinkSync(join(dir, name));
else console.log("dry run: nothing was deleted, add --apply to delete");
