/* global URL, process, console, Buffer */
// Shared parts of the encrypted backup scripts (backup.mjs and verify.mjs, docs/backups.md, ADR 0031). The pure functions are unit tested
// in src/backup.test.ts, the rest talks to the terminal, to gpg and to the PostgreSQL client tools and is rehearsed against gym-QAE only.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { QAE_REF, DEV_REF } from "./qae-only.mjs";
import { SUPABASE_CA_FILE } from "./tls.mjs";

export const TARGETS = { dev: DEV_REF, qae: QAE_REF };
export const MIN_PASSPHRASE_LENGTH = 12;
export const TEST_PASSPHRASE_VAR = "BACKUP_TEST_PASSPHRASE_FILE";
/** The schemas that hold our data, see the header of backup.mjs for why these and not the others */
export const BACKUP_SCHEMAS = ["app", "public", "auth", "drizzle"];

/** Checks the text of a postgres URL against the project of the target. Never throws and the reason never holds the URL */
export function checkBackupDatabaseUrl(text, target) {
  const ref = TARGETS[target];
  if (!ref) return { ok: false, reason: "the target must be dev or qae" };
  const raw = String(text ?? "");
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "the database URL cannot be parsed" };
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") return { ok: false, reason: "the database URL is not a postgres:// URL" };
  if (raw.includes("?") || url.search !== "" || url.hash !== "") return { ok: false, reason: "the database URL has a query string or a fragment, which is refused" };
  if (url.port === "6543") return { ok: false, reason: "port 6543 is the transaction pooler, which does not work with pg_dump. Use port 5432 (session pooler or direct connection)" };
  const other = Object.entries(TARGETS).find(([name]) => name !== target)[1];
  if (raw.includes(other)) return { ok: false, reason: `the database URL names the other project, not the ${target} one` };
  const user = decodeURIComponent(url.username);
  const pooler = url.hostname.endsWith(".pooler.supabase.com") && user === `postgres.${ref}`;
  const direct = url.hostname === `db.${ref}.supabase.co` && user === "postgres";
  if (!pooler && !direct) return { ok: false, reason: `the database URL does not point to the ${target} project` };
  return { ok: true };
}

/** The connection of the child process as PG* variables: nothing secret goes into argv, where other processes could read it */
export function pgEnvFromUrl(text) {
  const url = new URL(text);
  return {
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.replace(/^\//, "")) || "postgres",
    PGSSLMODE: "verify-full",
    PGSSLROOTCERT: SUPABASE_CA_FILE,
  };
}

/** True when the path is the repository root or anything under it. Windows paths compare ignoring case */
export function isInsideRepo(path, repoRoot) {
  const fold = (p) => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p));
  const rel = relative(fold(repoRoot), fold(path));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** Resolves symlinks of the deepest existing part of a path, so a link into the repository cannot hide it */
export function realPathLoose(path) {
  let current = resolve(path);
  const rest = [];
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) break;
    rest.unshift(current.slice(parent.length).replace(/^[\\/]+/, ""));
    current = parent;
  }
  return resolve(realpathSync(current), ...rest);
}

/** Looks for a .git entry in the folder or in a parent: the output may not be in ANY repository, not only in this one */
export function findGitAncestor(path) {
  let current = realPathLoose(path);
  for (;;) {
    if (existsSync(join(current, ".git"))) return current;
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/** Decides if an output folder is allowed. Returns { ok: true } or { ok: false, reason } */
export function checkOutputDir(dir, repoRoot) {
  let real;
  let root;
  try {
    real = realPathLoose(dir);
    root = realPathLoose(repoRoot);
  } catch {
    return { ok: false, reason: "the output folder or the repository root cannot be resolved, check the path" };
  }
  if (isInsideRepo(real, root)) return { ok: false, reason: "the output folder is inside the repository, backups must never live there" };
  if (findGitAncestor(real)) return { ok: false, reason: "the output folder is inside a git repository, backups must never live there" };
  return { ok: true };
}

/** The name of a sync service when the path looks like one of its folders, else null. A warning, not a refusal: the file is encrypted */
export function cloudFolderHint(path) {
  const match = /[\\/](onedrive[^\\/]*|dropbox[^\\/]*|google drive[^\\/]*|googledrive[^\\/]*|icloud[^\\/]*|mega[^\\/]*|sync)(?=[\\/]|$)/i.exec(String(path));
  return match ? match[1] : null;
}

/**
 * The test passphrase variable is allowed for qae only. target is the one the script was told (backup) or the one read from the file
 * name (verify). The file name check protects against mistakes, not against someone who renames a file
 */
export function checkTestVarForTarget(env, target) {
  if (env[TEST_PASSPHRASE_VAR] && target !== "qae") return { ok: false, reason: `${TEST_PASSPHRASE_VAR} is only accepted for the qae target, unset it` };
  return { ok: true };
}

/** Only these variables reach pg_dump, pg_restore and gpg. The shell may hold PGHOSTADDR, PGSERVICE, PGOPTIONS, PGSSLROOTCERT and others that change where or how they connect */
const ENV_WHITELIST = ["PATH", "SYSTEMROOT", "SystemDrive", "WINDIR", "COMSPEC", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "GNUPGHOME", "LANG"];
export function childEnv(base, extra = {}) {
  const out = {};
  for (const name of ENV_WHITELIST) if (base[name] !== undefined) out[name] = base[name];
  return { ...out, ...extra };
}

/** Passphrase rules: at least 12 characters, no line breaks (gpg reads the first line only), no spaces at the ends */
export function validatePassphrase(value) {
  const text = String(value ?? "");
  if (/[\r\n\0]/.test(text)) return { ok: false, reason: "the passphrase cannot contain line breaks" };
  if (text.length < MIN_PASSPHRASE_LENGTH) return { ok: false, reason: `the passphrase needs at least ${MIN_PASSPHRASE_LENGTH} characters` };
  if (text.trim().length !== text.length) return { ok: false, reason: "the passphrase cannot start or end with spaces" };
  return { ok: true };
}

/** gym-<target>-<UTC timestamp>.dump.gpg, for example gym-qae-20261116T093000Z.dump.gpg */
export function buildBackupFileName(target, date = new Date()) {
  if (!TARGETS[target]) throw new Error("the target must be dev or qae");
  const stamp = date.toISOString().replace(/\.\d+Z$/, "Z").replace(/[-:]/g, "");
  return `gym-${target}-${stamp}.dump.gpg`;
}

export const MIN_KEEP = 3;
const BACKUP_NAME = /^gym-(dev|qae)-(\d{8}T\d{6}Z)\.dump\.gpg$/;

/**
 * Which backup files to keep and which are old enough to delete (docs/ransomware.md). Per target, the newest `keep` stay, never fewer than MIN_KEEP.
 * Only names that look exactly like a backup are touched. A .partial file, a folder or any other name is ignored, never listed for deletion
 */
export function planRetention(names, keep = MIN_KEEP, now = new Date()) {
  if (!Number.isInteger(keep) || keep < MIN_KEEP) return { ok: false, reason: `keep must be a whole number of ${MIN_KEEP} or more` };
  // A stamp later than now plus one day is bogus (or a wrong clock): it must not count as the newest and push out a real copy
  const latest = new Date(now.getTime() + 864e5).toISOString().replace(/\.\d+Z$/, "Z").replace(/[-:]/g, "");
  const byTarget = { dev: [], qae: [] };
  const ignored = [];
  for (const name of names) {
    const match = BACKUP_NAME.exec(name);
    if (match && match[2] <= latest) byTarget[match[1]].push({ name, stamp: match[2] });
    else ignored.push(name);
  }
  const kept = [];
  const remove = [];
  for (const list of Object.values(byTarget)) {
    list.sort((a, b) => (a.stamp < b.stamp ? 1 : a.stamp > b.stamp ? -1 : 0));
    kept.push(...list.slice(0, keep).map((x) => x.name));
    remove.push(...list.slice(keep).map((x) => x.name));
  }
  return { ok: true, keep: kept, remove, ignored };
}

/** The target named by a backup file name, or null */
export function targetOfFileName(name) {
  const match = /^gym-(dev|qae)-\d{8}T\d{6}Z\.dump\.gpg$/.exec(String(name));
  return match ? match[1] : null;
}

/** Parses `pg_restore --list`: the number of entries and the names of the tables of one schema. Names only, never data */
export function parseRestoreList(text, schema = "public") {
  let entries = 0;
  const tables = [];
  const header = /^;\s*Entries:\s*(\d+)/m.exec(text);
  for (const line of text.split(/\r?\n/)) {
    if (line === "" || line.startsWith(";")) continue;
    entries += 1;
    const match = /^\d+; \d+ \d+ TABLE (\S+) (\S+) /.exec(line);
    if (match && match[1] === schema) tables.push(match[2]);
  }
  return { entries, declared: header ? Number(header[1]) : null, tables: tables.sort() };
}

/** A path to a tool: PATH first, then the usual places of this machine */
export function findTool(name, extraDirs) {
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  const probe = spawnSync(name, ["--version"], { stdio: "ignore" });
  if (!probe.error && probe.status === 0) return name;
  for (const dir of extraDirs) if (existsSync(join(dir, exe))) return join(dir, exe);
  throw new Error(`${name} was not found. Install it or add it to PATH (see docs/backups.md)`);
}
export const findPgTool = (name) =>
  findTool(name, ["C:/Program Files/PostgreSQL/18/bin", "C:/Program Files/PostgreSQL/17/bin", "/usr/lib/postgresql/17/bin"]);
export const findGpg = () => findTool("gpg", ["C:/Program Files/Git/usr/bin", "C:/Program Files (x86)/GnuPG/bin", "/usr/bin"]);

/** Reads one line from the terminal without echo. Returns a Buffer so it can be wiped. Ctrl+C aborts */
export function readHidden(prompt) {
  return new Promise((resolvePromise, reject) => {
    const input = process.stdin;
    if (!input.isTTY) return reject(new Error("a terminal is needed to type the passphrase without echo"));
    process.stderr.write(prompt);
    const chars = [];
    input.setRawMode(true);
    input.resume();
    const finish = (fn) => {
      input.setRawMode(false);
      input.pause();
      input.removeListener("data", onData);
      process.stderr.write("\n");
      fn();
    };
    const onData = (chunk) => {
      for (const ch of chunk.toString("utf8")) {
        if (ch === "\r" || ch === "\n") return finish(() => resolvePromise(Buffer.from(chars.join(""), "utf8")));
        if (ch === "\u0003") return finish(() => reject(new Error("cancelled")));
        if (ch === "\u007f" || ch === "\b") chars.pop();
        else chars.push(ch);
      }
    };
    input.on("data", onData);
  });
}

/**
 * The passphrase as a Buffer. By hand in the terminal, asked twice when `confirm` is set. The only other source is the file named by
 * BACKUP_TEST_PASSPHRASE_FILE, which exists for the rehearsal on gym-QAE and is refused for anything else (ADR 0031)
 */
export async function obtainPassphrase({ target, confirm }) {
  const file = process.env[TEST_PASSPHRASE_VAR];
  if (file) {
    const guard = checkTestVarForTarget(process.env, target);
    if (!guard.ok) throw new Error(guard.reason);
    return checked(Buffer.from(readFileSync(file, "utf8").replace(/^\uFEFF/, "").replace(/[\r\n]+$/, ""), "utf8"), confirm);
  }
  const first = await readHidden("Passphrase: ");
  if (confirm) {
    const second = await readHidden("Repeat the passphrase: ");
    const same = first.equals(second);
    second.fill(0);
    if (!same) {
      first.fill(0);
      throw new Error("the two passphrases are different");
    }
  }
  return checked(first, confirm);
}

// The strength rules apply when a passphrase is CREATED, not when an old one is typed to open a file
function checked(buf, validate) {
  if (validate) {
    const result = validatePassphrase(buf.toString("utf8"));
    if (!result.ok) {
      buf.fill(0);
      throw new Error(result.reason);
    }
  }
  return buf;
}

/**
 * Writes the passphrase and a line break to the stdin of gpg, then wipes the buffers. gpg is started with --passphrase-fd 0: it reads ONLY the
 * first line of stdin as the passphrase and the rest of stdin is the data. (The extra descriptor 3 does not reach the gpg of Git for Windows
 * from Node, it fails with "Bad file descriptor".) When `end` is set the stream is closed, for gpg --decrypt, which reads its data from a file
 */
export function feedPassphrase(stream, passphrase, end) {
  const line = Buffer.concat([passphrase, Buffer.from("\n")]);
  passphrase.fill(0);
  if (end) stream.end(line, () => line.fill(0));
  else stream.write(line, () => line.fill(0));
}

/** Removes from a text everything that identifies the connection, for the error output of the child processes */
export function redact(text, env) {
  let out = String(text);
  for (const key of ["PGPASSWORD", "PGUSER", "PGHOST"]) {
    const value = env[key];
    if (value) out = out.split(value).join("<redacted>");
  }
  return out.replace(/postgres(ql)?:\/\/\S+/g, "<redacted-url>").replace(new RegExp(`(${DEV_REF}|${QAE_REF})`, "g"), "<ref>");
}

export function fail(message, code = 1) {
  console.error(`backup: ${message}`);
  process.exit(code);
}

export const GPG_FLAGS = ["--batch", "--no-tty", "--quiet", "--no-symkey-cache", "--pinentry-mode", "loopback", "--passphrase-fd", "0"];
