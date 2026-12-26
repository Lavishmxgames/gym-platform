/* global process */
// The erasure log outside the database (docs/backups.md, ADR 0042). The pure parts live here so src/erasure-log.test.ts can run them
// with no database. The script erasures-export.mjs only connects, reads and calls exportErasureLog.
import { chmodSync, constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const LOG_FILE_NAME = "erasures.log";
/** The one retention rule (docs/backups.md, ADR 0042): a line lives 180 days after the erasure. A backup file may be at most 150 days old, a 30 day margin */
export const LOG_RETENTION_DAYS = 180;
export const MAX_BACKUP_AGE_DAYS = 150;
const BACKUP_NAME = /^gym-(?:dev|qae)-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.dump\.gpg$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// <uuid> <ISO date time>, for example 3f2c0b9e-0000-0000-0000-000000000000 2026-12-01T10:15:00Z (a fake id). Seconds, no milliseconds
const LINE = /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}) (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)$/;

export const isUuid = (value) => typeof value === "string" && UUID.test(value);

/** 2026-12-01T10:15:00Z, the format of the log. Throws on a date that is not valid */
export function formatLogDate(date) {
  const time = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(time.getTime())) throw new Error("invalid date");
  return time.toISOString().replace(/\.\d+Z$/, "Z");
}

/**
 * Reads the text of a log. Ids are lowercased. A line that is not `<uuid> <date>` is counted and returned in `invalidLines`, verbatim:
 * the caller decides, it is never silently dropped (a lost line is a person who can come back after a restore). Blank lines are ignored
 */
export function parseErasureLog(text) {
  const entries = new Map();
  const invalidLines = [];
  let invalid = 0;
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") continue;
    const match = LINE.exec(line);
    if (!match || Number.isNaN(new Date(match[2]).getTime())) {
      invalid += 1;
      invalidLines.push(raw.replace(/\r$/, ""));
      continue;
    }
    const id = match[1].toLowerCase();
    const known = entries.get(id);
    if (!known || known < match[2]) entries.set(id, match[2]);
  }
  return { entries, invalid, invalidLines };
}

/** Joins the file and the rows of the database. One line per id, the latest date wins. Rows with a bad id or date are skipped and counted */
export function mergeErasureLog(existing, rows) {
  const entries = new Map(existing);
  let skipped = 0;
  let added = 0;
  for (const row of rows) {
    const id = String(row?.user_id ?? "").toLowerCase();
    let when;
    try {
      when = formatLogDate(row?.erased_at);
    } catch {
      skipped += 1;
      continue;
    }
    if (!isUuid(id)) {
      skipped += 1;
      continue;
    }
    const known = entries.get(id);
    if (known === undefined) added += 1;
    if (known === undefined || known < when) entries.set(id, when);
  }
  return { entries, added, skipped };
}

/** Oldest first, then by id, so two exports of the same data give the same file. Ends with a line break unless it is empty */
export function formatErasureLog(entries, extraLines = []) {
  const lines = [...entries].sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([id, when]) => `${id} ${when}`);
  lines.push(...extraLines);
  return lines.length === 0 ? "" : `${lines.join("\n")}\n`;
}

/** Drops the lines older than `days` (never fewer than LOG_RETENTION_DAYS). Returns the kept lines and how many left */
export function expireEntries(entries, now = new Date(), days = LOG_RETENTION_DAYS) {
  if (!Number.isInteger(days) || days < LOG_RETENTION_DAYS) throw new Error(`the period must be a whole number of ${LOG_RETENTION_DAYS} days or more`);
  const limit = formatLogDate(new Date(now.getTime() - days * 864e5));
  const kept = new Map();
  let expired = 0;
  for (const [id, when] of entries) {
    if (when < limit) expired += 1;
    else kept.set(id, when);
  }
  return { entries: kept, expired };
}

/** Names of backup files older than `days`, by the time stamp in the name. Names only. Other names are ignored */
export function findOldBackups(names, now = new Date(), days = MAX_BACKUP_AGE_DAYS) {
  const limit = now.getTime() - days * 864e5;
  return names.filter((name) => {
    const m = BACKUP_NAME.exec(name);
    return m !== null && Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) < limit;
  });
}

/** Refuses a path that is a link: a link could send the log (or its copy) somewhere else */
function refuseLink(path) {
  let stat;
  try {
    stat = lstatSync(path);
  } catch {
    return;
  }
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error("erasures.log, its copy or its temporary file is a link or not a plain file, nothing was written");
}

/**
 * The old file is copied to erasures.log.bak first (mode 600). The new file is created exclusively next to its final name and renamed, so a
 * failure never leaves half a log. Links are refused. Owner only mode (a no op on Windows)
 */
export function writeLogFile(dir, text) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const finalPath = join(dir, LOG_FILE_NAME);
  const partialPath = `${finalPath}.partial`;
  const backupPath = `${finalPath}.bak`;
  for (const path of [finalPath, partialPath, backupPath]) refuseLink(path);
  const previous = process.umask(0o077);
  try {
    // A stale temporary file of a failed run is a plain file (checked above): remove it, then create with the exclusive flag
    if (existsSync(partialPath)) unlinkSync(partialPath);
    if (existsSync(finalPath)) {
      if (existsSync(backupPath)) unlinkSync(backupPath);
      copyFileSync(finalPath, backupPath, constants.COPYFILE_EXCL);
      chmodSync(backupPath, 0o600);
    }
    writeFileSync(partialPath, text, { mode: 0o600, flag: "wx" });
    chmodSync(partialPath, 0o600);
    renameSync(partialPath, finalPath);
    chmodSync(finalPath, 0o600);
  } catch (error) {
    if (existsSync(partialPath)) unlinkSync(partialPath);
    throw error;
  } finally {
    process.umask(previous);
  }
  return finalPath;
}

/** The number of the first line of the file that is not valid, for the message (never its content) */
function firstInvalidLine(path) {
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  const index = lines.findIndex((line) => line.trim() !== "" && !LINE.test(line.trim()));
  return index + 1;
}

/**
 * Merges the rows into the log of the folder. With dryRun nothing is written. Returns counts only, never an id.
 * fetchRows is the read of the database: () => Promise<{ user_id: string, erased_at: Date | string }[]>
 */
export async function exportErasureLog({ dir, fetchRows, dryRun = false, expire = false, keepInvalid = false, now = new Date() }) {
  const path = join(dir, LOG_FILE_NAME);
  refuseLink(path);
  const existing = existsSync(path) ? parseErasureLog(readFileSync(path, "utf8")) : { entries: new Map(), invalid: 0, invalidLines: [] };
  // A line that is not valid may be an erasure that was typed wrong. Never overwrite it: stop, unless the owner asks to keep it verbatim
  if (existing.invalid > 0 && !keepInvalid) {
    throw Object.assign(new Error("invalid lines"), { gym: `erasures.log has ${existing.invalid} line(s) that are not "<uuid> <date>" (first at line ${firstInvalidLine(path)}). Nothing was written. Fix them by hand, or run again with --keep-invalid to keep them as they are` });
  }
  const rows = await fetchRows();
  const merged = mergeErasureLog(existing.entries, rows);
  const kept = expire ? expireEntries(merged.entries, now) : { entries: merged.entries, expired: 0 };
  // Never write a log that would lose lines: counting EVERY line of the file, valid or not. Lines leave only through the expiry above
  const before = existing.entries.size + existing.invalid;
  const after = kept.entries.size + existing.invalidLines.length + kept.expired;
  if (after < before) throw new Error("the new log would be shorter than the file, nothing was written");
  if (!dryRun) writeLogFile(dir, formatErasureLog(kept.entries, existing.invalidLines));
  return { fromDatabase: rows.length, inFile: existing.entries.size, added: merged.added, expired: kept.expired, total: kept.entries.size, keptInvalid: existing.invalidLines.length, skippedRows: merged.skipped, written: !dryRun };
}
