import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { TARGETS } from "../scripts/backup-common.mjs";
import { expireEntries, exportErasureLog, findOldBackups, formatErasureLog, formatLogDate, isUuid, LOG_FILE_NAME, mergeErasureLog, parseErasureLog } from "../scripts/erasure-log.mjs";

// The erasure log outside the database (ADR 0042, docs/backups.md). Fake ids, fake dates, no database: the read is a function we pass in.
const script = fileURLToPath(new URL("../scripts/erasures-export.mjs", import.meta.url));
const id = (n: number) => `00000000-0000-4000-d000-${String(n).padStart(12, "0")}`;
const folders: string[] = [];
const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), "erasures-"));
  folders.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("the format", () => {
  it("is `<uuid> <ISO date time>` in UTC, with seconds and no milliseconds", () => {
    expect(formatLogDate(new Date("2026-12-01T10:15:00.789Z"))).toBe("2026-12-01T10:15:00Z");
    expect(formatLogDate("2026-12-01T12:15:00+02:00")).toBe("2026-12-01T10:15:00Z");
    expect(() => formatLogDate("nope")).toThrow();
    expect(formatErasureLog(new Map([[id(2), "2026-12-02T00:00:00Z"], [id(1), "2026-12-01T10:15:00Z"]]))).toBe(
      `${id(1)} 2026-12-01T10:15:00Z\n${id(2)} 2026-12-02T00:00:00Z\n`,
    );
    expect(formatErasureLog(new Map())).toBe("");
  });

  it("parses what it writes, lowercases the id and returns every line that is not valid, verbatim, so the caller can keep it", () => {
    const text = `${id(1)} 2026-12-01T10:15:00Z\r\n\n  ${id(2)} 2026-12-02T00:00:00Z  \nnot a line\n${id(3)}\n${id(4)} yesterday\nperson@example.test 2026-12-01T10:15:00Z\n${id(5)} 2026-13-45T10:15:00Z\n`;
    const parsed = parseErasureLog(text);
    expect([...parsed.entries.keys()]).toEqual([id(1), id(2)]);
    expect(parsed.invalid).toBe(5);
    expect(parsed.invalidLines).toEqual(["not a line", id(3), `${id(4)} yesterday`, "person@example.test 2026-12-01T10:15:00Z", `${id(5)} 2026-13-45T10:15:00Z`]);
    expect(parseErasureLog(formatErasureLog(parsed.entries)).entries).toEqual(parsed.entries);
    expect(parseErasureLog(undefined)).toEqual({ entries: new Map(), invalid: 0, invalidLines: [] });
    // An upper case id is the same person: it is lowercased, not dropped
    expect([...parseErasureLog(`${id(1).toUpperCase()} 2026-12-01T10:15:00Z`).entries.keys()]).toEqual([id(1)]);
  });

  it("recognises a uuid exactly", () => {
    expect(isUuid(id(1))).toBe(true);
    for (const bad of ["", "x", id(1).toUpperCase(), `${id(1)} `, `'${id(1)}'`, `${id(1)}'; drop table x; --`, null, 5]) expect(isUuid(bad), String(bad)).toBe(false);
  });
});

describe("the merge", () => {
  it("only adds and refreshes: a line of the file that the database no longer has stays, the latest date wins", () => {
    const existing = new Map([[id(1), "2026-12-01T10:15:00Z"], [id(2), "2026-12-05T00:00:00Z"]]);
    const merged = mergeErasureLog(existing, [
      { user_id: id(2), erased_at: new Date("2026-12-03T00:00:00Z") },
      { user_id: id(1), erased_at: new Date("2026-12-09T00:00:00Z") },
      { user_id: id(3), erased_at: "2026-12-10T00:00:00Z" },
    ]);
    expect(merged.added).toBe(1);
    expect(Object.fromEntries(merged.entries)).toEqual({
      [id(1)]: "2026-12-09T00:00:00Z",
      [id(2)]: "2026-12-05T00:00:00Z",
      [id(3)]: "2026-12-10T00:00:00Z",
    });
    expect(existing.size).toBe(2);
  });

  it("skips and counts a row with a bad id or date", () => {
    const merged = mergeErasureLog(new Map(), [
      { user_id: "x", erased_at: new Date() },
      { user_id: id(1), erased_at: "nope" },
      { user_id: null, erased_at: null },
      { user_id: id(2), erased_at: "2026-12-01T00:00:00Z" },
    ]);
    expect(merged.skipped).toBe(3);
    expect([...merged.entries.keys()]).toEqual([id(2)]);
  });
});

describe("exportErasureLog", () => {
  const rows = [
    { user_id: id(1), erased_at: new Date("2026-12-01T10:15:00Z") },
    { user_id: id(2), erased_at: new Date("2026-12-02T08:00:00Z") },
  ];

  it("writes erasures.log with one line per row, owner only, and returns counts and no id", async () => {
    const dir = tmp();
    const result = await exportErasureLog({ dir, fetchRows: async () => rows });
    expect(result).toEqual({ fromDatabase: 2, inFile: 0, added: 2, expired: 0, total: 2, keptInvalid: 0, skippedRows: 0, written: true });
    expect(JSON.stringify(result)).not.toContain(id(1));
    expect(readFileSync(join(dir, LOG_FILE_NAME), "utf8")).toBe(`${id(1)} 2026-12-01T10:15:00Z\n${id(2)} 2026-12-02T08:00:00Z\n`);
    // POSIX modes only: on Windows the ACL of the profile applies and the mode bits are not meaningful
    if (process.platform !== "win32") expect(statSync(join(dir, LOG_FILE_NAME)).mode & 0o777).toBe(0o600);
    expect(existsSync(join(dir, `${LOG_FILE_NAME}.partial`))).toBe(false);
  });

  it("writes nothing with dryRun, not even an empty file", async () => {
    const dir = tmp();
    const result = await exportErasureLog({ dir, dryRun: true, fetchRows: async () => rows });
    expect(result).toMatchObject({ fromDatabase: 2, added: 2, total: 2, written: false });
    expect(existsSync(join(dir, LOG_FILE_NAME))).toBe(false);
  });

  it("is repeatable: a second run changes nothing, and a new row is added to the lines already there", async () => {
    const dir = tmp();
    await exportErasureLog({ dir, fetchRows: async () => rows });
    const first = readFileSync(join(dir, LOG_FILE_NAME), "utf8");
    const again = await exportErasureLog({ dir, fetchRows: async () => rows });
    expect(again).toMatchObject({ inFile: 2, added: 0, total: 2 });
    expect(readFileSync(join(dir, LOG_FILE_NAME), "utf8")).toBe(first);
    await exportErasureLog({ dir, fetchRows: async () => [{ user_id: id(3), erased_at: new Date("2026-12-03T00:00:00Z") }] });
    expect(readFileSync(join(dir, LOG_FILE_NAME), "utf8")).toBe(`${first}${id(3)} 2026-12-03T00:00:00Z\n`);
  });

  it("keeps the lines of the owner when the database is empty, as after a purge or a restore", async () => {
    const dir = tmp();
    writeFileSync(join(dir, LOG_FILE_NAME), `${id(9)} 2026-11-01T00:00:00Z\n`);
    const result = await exportErasureLog({ dir, fetchRows: async () => [] });
    expect(result).toMatchObject({ fromDatabase: 0, inFile: 1, added: 0, total: 1 });
    expect(readFileSync(join(dir, LOG_FILE_NAME), "utf8")).toBe(`${id(9)} 2026-11-01T00:00:00Z\n`);
  });

  it("writes nothing when the read fails and leaves the old file as it was", async () => {
    const dir = tmp();
    writeFileSync(join(dir, LOG_FILE_NAME), `${id(9)} 2026-11-01T00:00:00Z\n`);
    await expect(exportErasureLog({ dir, fetchRows: async () => Promise.reject(new Error("down")) })).rejects.toThrow("down");
    expect(readFileSync(join(dir, LOG_FILE_NAME), "utf8")).toBe(`${id(9)} 2026-11-01T00:00:00Z\n`);
  });
});

describe("the script", () => {
  const run = (args: string[], env: Record<string, string> = {}) =>
    spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env: { PATH: process.env.PATH ?? "", SYSTEMROOT: process.env.SYSTEMROOT ?? "", ...env } });

  it("refuses without a target, with an unknown target and with an unknown argument", () => {
    for (const args of [[], ["prod"], ["dev", "--force"]]) {
      const result = run(args, { DATABASE_URL: "postgres://x" });
      expect(result.status, args.join(" ")).toBe(1);
    }
  });

  it("refuses without DATABASE_URL, and with the URL of another project, without printing the URL", () => {
    const secret = "s3cretpassw0rd";
    const none = run(["dev"]);
    expect(none.status).toBe(1);
    const other = run(["dev", "--dry-run"], { DATABASE_URL: `postgres://postgres:${secret}@db.notmyproject.supabase.co:5432/postgres` });
    expect(other.status).toBe(1);
    expect(other.stderr).toMatch(/refused/);
    expect(other.stdout + other.stderr).not.toContain(secret);
    expect(other.stdout + other.stderr).not.toContain("notmyproject");
  });

  it("refuses an output folder inside the repository", () => {
    // A URL of the right shape for qae (a fake password) gets past the first check, so the folder check is the one that refuses. It never connects
    const url = `postgres://postgres.${TARGETS.qae}:fakepassword@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`;
    const result = run(["qae", "--out", fileURLToPath(new URL("../", import.meta.url))], { DATABASE_URL: url });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/inside the repository|git repository/);
    expect(result.stderr).not.toContain("fakepassword");
  });
});

describe("a damaged file loses nothing", () => {
  const damaged = `${id(1)} 2026-12-01T10:15:00Z\nnot a line\n${id(2).toUpperCase()} 2026-12-02T00:00:00Z\n${id(3)} yesterday\n`;

  it("refuses to write when a line is not valid, says which line and not its content, and leaves the file as it was", async () => {
    const dir = tmp();
    writeFileSync(join(dir, LOG_FILE_NAME), damaged);
    await expect(exportErasureLog({ dir, fetchRows: async () => [{ user_id: id(4), erased_at: new Date("2026-12-03T00:00:00Z") }] })).rejects.toMatchObject({
      gym: expect.stringMatching(/2 line\(s\).*line 2\b.*--keep-invalid/),
    });
    expect(readFileSync(join(dir, LOG_FILE_NAME), "utf8")).toBe(damaged);
    expect(existsSync(join(dir, `${LOG_FILE_NAME}.bak`))).toBe(false);
  });

  it("with keepInvalid copies every bad line unchanged, keeps every valid one, and saves the old file as .bak with mode 600", async () => {
    const dir = tmp();
    writeFileSync(join(dir, LOG_FILE_NAME), damaged);
    const result = await exportErasureLog({ dir, keepInvalid: true, fetchRows: async () => [{ user_id: id(4), erased_at: new Date("2026-12-03T00:00:00Z") }] });
    expect(result).toMatchObject({ keptInvalid: 2, added: 1, total: 3, written: true });
    const text = readFileSync(join(dir, LOG_FILE_NAME), "utf8");
    expect(text).toBe(`${id(1)} 2026-12-01T10:15:00Z\n${id(2)} 2026-12-02T00:00:00Z\n${id(4)} 2026-12-03T00:00:00Z\nnot a line\n${id(3)} yesterday\n`);
    expect(readFileSync(join(dir, `${LOG_FILE_NAME}.bak`), "utf8")).toBe(damaged);
    if (process.platform !== "win32") expect(statSync(join(dir, `${LOG_FILE_NAME}.bak`)).mode & 0o777).toBe(0o600);
  });

  it("copies the old file to .bak before every write, so one bad run can be undone", async () => {
    const dir = tmp();
    writeFileSync(join(dir, LOG_FILE_NAME), `${id(1)} 2026-12-01T10:15:00Z\n`);
    await exportErasureLog({ dir, fetchRows: async () => [{ user_id: id(2), erased_at: new Date("2026-12-02T00:00:00Z") }] });
    expect(readFileSync(join(dir, `${LOG_FILE_NAME}.bak`), "utf8")).toBe(`${id(1)} 2026-12-01T10:15:00Z\n`);
  });

  it("refuses a link for the log, and writes nothing", async () => {
    const dir = tmp();
    const target = join(dir, "elsewhere.txt");
    writeFileSync(target, "");
    try {
      symlinkSync(target, join(dir, LOG_FILE_NAME));
    } catch {
      return; // no permission to make links on this machine
    }
    await expect(exportErasureLog({ dir, fetchRows: async () => [] })).rejects.toThrow(/link|plain file/);
    expect(readFileSync(target, "utf8")).toBe("");
  });
});

describe("the retention rule", () => {
  const now = new Date("2027-06-30T00:00:00Z");

  it("drops only the lines older than 180 days and refuses a shorter period", () => {
    const entries = new Map([[id(1), "2026-12-01T00:00:00Z"], [id(2), "2027-01-01T00:00:00Z"], [id(3), "2027-06-29T00:00:00Z"]]);
    const result = expireEntries(entries, now);
    expect([...result.entries.keys()]).toEqual([id(2), id(3)]);
    expect(result.expired).toBe(1);
    expect(entries.size).toBe(3);
    for (const days of [0, 179, 180.5, Number.NaN]) expect(() => expireEntries(entries, now, days)).toThrow();
  });

  it("removes expired lines only with expire, and a dry run writes nothing", async () => {
    const dir = tmp();
    writeFileSync(join(dir, LOG_FILE_NAME), `${id(1)} 2026-12-01T00:00:00Z\n${id(2)} 2027-06-01T00:00:00Z\n`);
    const dry = await exportErasureLog({ dir, fetchRows: async () => [], expire: true, dryRun: true, now });
    expect(dry).toMatchObject({ expired: 1, total: 1, written: false });
    expect(readFileSync(join(dir, LOG_FILE_NAME), "utf8")).toContain(id(1));
    await exportErasureLog({ dir, fetchRows: async () => [], now });
    expect(readFileSync(join(dir, LOG_FILE_NAME), "utf8")).toContain(id(1));
    await exportErasureLog({ dir, fetchRows: async () => [], expire: true, now });
    expect(readFileSync(join(dir, LOG_FILE_NAME), "utf8")).toBe(`${id(2)} 2027-06-01T00:00:00Z\n`);
  });

  it("names the backup files older than 150 days and nothing else", () => {
    const names = ["gym-dev-20260101T000000Z.dump.gpg", "gym-qae-20270601T000000Z.dump.gpg", "gym-dev-20270101T000000Z.dump.gpg.partial", "erasures.log"];
    expect(findOldBackups(names, now)).toEqual(["gym-dev-20260101T000000Z.dump.gpg"]);
    expect(findOldBackups(names, now, 20)).toEqual(["gym-dev-20260101T000000Z.dump.gpg", "gym-qae-20270601T000000Z.dump.gpg"]);
  });
});
