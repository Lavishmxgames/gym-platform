/* global process */
// The erasure log outside the database (docs/backups.md, ADR 0042). The pure parts live here so src/erasure-log.test.ts can run them
// with no database. The script erasures-export.mjs only connects, reads and calls exportErasureLog.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const LOG_FILE_NAME = "erasures.log";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// <uuid> <ISO date time>, for example 3f2c0b9e-0000-0000-0000-000000000000 2026-12-01T10:15:00Z (a fake id). Seconds, no milliseconds
const LINE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}) (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)$/;

export const isUuid = (value) => typeof value === "string" && UUID.test(value);

/** 2026-12-01T10:15:00Z, the format of the log. Throws on a date that is not valid */
export function formatLogDate(date) {
  const time = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(time.getTime())) throw new Error("invalid date");
  return time.toISOString().replace(/\.\d+Z$/, "Z");
}

/** Reads the text of a log. A line that is not `<uuid> <date>` is counted and dropped, never copied. Blank lines are ignored */
export function parseErasureLog(text) {
  const entries = new Map();
  let invalid = 0;
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") continue;
    const match = LINE.exec(line);
    if (!match || Number.isNaN(new Date(match[2]).getTime())) {
      invalid += 1;
      continue;
    }
    const known = entries.get(match[1]);
    if (!known || known < match[2]) entries.set(match[1], match[2]);
  }
  return { entries, invalid };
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
export function formatErasureLog(entries) {
  const lines = [...entries].sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([id, when]) => `${id} ${when}`);
  return lines.length === 0 ? "" : `${lines.join("\n")}\n`;
}

/** The file is written next to its final name and renamed, so a failure never leaves half a log. Owner only mode (a no op on Windows) */
export function writeLogFile(dir, text) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const finalPath = join(dir, LOG_FILE_NAME);
  const partialPath = `${finalPath}.partial`;
  const previous = process.umask(0o077);
  try {
    writeFileSync(partialPath, text, { mode: 0o600, flag: "w" });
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

/**
 * Merges the rows into the log of the folder. With dryRun nothing is written. Returns counts only, never an id.
 * fetchRows is the read of the database: () => Promise<{ user_id: string, erased_at: Date | string }[]>
 */
export async function exportErasureLog({ dir, fetchRows, dryRun = false }) {
  const path = join(dir, LOG_FILE_NAME);
  const existing = existsSync(path) ? parseErasureLog(readFileSync(path, "utf8")) : { entries: new Map(), invalid: 0 };
  const rows = await fetchRows();
  const merged = mergeErasureLog(existing.entries, rows);
  // Never write a log that would lose lines: the merge only adds and refreshes
  if (merged.entries.size < existing.entries.size) throw new Error("the merged log is shorter than the file, nothing was written");
  if (!dryRun) writeLogFile(dir, formatErasureLog(merged.entries));
  return { fromDatabase: rows.length, inFile: existing.entries.size, added: merged.added, total: merged.entries.size, droppedFromFile: existing.invalid, skippedRows: merged.skipped, written: !dryRun };
}
