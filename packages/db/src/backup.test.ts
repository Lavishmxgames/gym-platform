import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildBackupFileName,
  checkBackupDatabaseUrl,
  checkOutputDir,
  isInsideRepo,
  parseRestoreList,
  pgEnvFromUrl,
  redact,
  targetOfFileName,
  validatePassphrase,
} from "../scripts/backup-common.mjs";

// The pure parts of the encrypted backup scripts (docs/backups.md, ADR 0031). Nothing here needs a database, gpg or the PostgreSQL tools.
// The URLs are fakes.
const QAE = "yhfhjhozonrofpcjyzqn";
const DEV = "xpaontsjxzwanacezqhl";
const REPO = resolve(import.meta.dirname, "../../..");

describe("checkBackupDatabaseUrl", () => {
  it("accepts the pooler and the direct URL of the matching project", () => {
    expect(checkBackupDatabaseUrl(`postgresql://postgres.${DEV}:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`, "dev")).toEqual({ ok: true });
    expect(checkBackupDatabaseUrl(`postgres://postgres:pw@db.${DEV}.supabase.co:5432/postgres`, "dev")).toEqual({ ok: true });
    expect(checkBackupDatabaseUrl(`postgresql://postgres.${QAE}:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`, "qae")).toEqual({ ok: true });
  });

  it.each([
    ["a dev URL for the qae target", `postgresql://postgres.${DEV}:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`, "qae"],
    ["a qae URL for the dev target", `postgresql://postgres.${QAE}:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`, "dev"],
    ["another project", "postgresql://postgres.abcdefghijklmnopqrst:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres", "dev"],
    ["the ref only in the password", `postgresql://postgres.other:${DEV}@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`, "dev"],
    ["a host that is not Supabase", `postgresql://postgres.${DEV}:pw@db.example.com:5432/postgres`, "dev"],
    ["a query string", `postgresql://postgres.${DEV}:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?host=evil.example.com`, "dev"],
    ["another protocol", `https://postgres.${DEV}:pw@aws-0-eu-west-1.pooler.supabase.com/postgres`, "dev"],
    ["text that is not a URL", "not a url", "dev"],
    ["an empty value", "", "dev"],
    ["an unknown target", `postgresql://postgres.${DEV}:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`, "prod"],
  ])("refuses %s", (_name, url, target) => {
    expect(checkBackupDatabaseUrl(url, target).ok).toBe(false);
  });

  it("never puts the URL in the reason", () => {
    const url = `postgresql://postgres.${DEV}:topsecret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`;
    const result = checkBackupDatabaseUrl(url, "qae");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).not.toMatch(/topsecret|aws-0|pooler/);
  });
});

describe("pgEnvFromUrl", () => {
  it("splits the URL into PG variables and decodes the password", () => {
    const env = pgEnvFromUrl(`postgresql://postgres.${QAE}:p%40ss%2Fw@aws-0-eu-west-1.pooler.supabase.com:6543/postgres`);
    expect(env).toMatchObject({ PGUSER: `postgres.${QAE}`, PGPASSWORD: "p@ss/w", PGPORT: "6543", PGDATABASE: "postgres", PGSSLMODE: "verify-full", PGSSLROOTCERT: expect.stringMatching(/supabase-prod-ca-2021\.crt$/) });
  });
});

describe("isInsideRepo and checkOutputDir", () => {
  it("detects the root, a child and a deep child of the repository", () => {
    expect(isInsideRepo(REPO, REPO)).toBe(true);
    expect(isInsideRepo(join(REPO, "backups"), REPO)).toBe(true);
    expect(isInsideRepo(join(REPO, "packages", "db", "out", "x"), REPO)).toBe(true);
  });

  it("does not take a sibling folder with the same prefix, or a parent, for the repository", () => {
    expect(isInsideRepo(`${REPO}-backups`, REPO)).toBe(false);
    expect(isInsideRepo(resolve(REPO, ".."), REPO)).toBe(false);
  });

  it("goes out of the repository with .. and is still caught when it comes back in", () => {
    expect(isInsideRepo(resolve(REPO, "packages", "..", "docs"), REPO)).toBe(true);
    expect(isInsideRepo(resolve(REPO, "..", "elsewhere"), REPO)).toBe(false);
  });

  it("refuses the repository, a folder that does not exist yet inside it, and the folder of the scripts", () => {
    expect(checkOutputDir(REPO, REPO).ok).toBe(false);
    expect(checkOutputDir(join(REPO, "does-not-exist-yet", "deeper"), REPO).ok).toBe(false);
    expect(checkOutputDir(join(REPO, "packages", "db", "scripts"), REPO).ok).toBe(false);
  });

  it("refuses a folder inside another git repository and accepts one outside any", () => {
    const base = mkdtempSync(join(tmpdir(), "backup-test-"));
    try {
      mkdirSync(join(base, "other-repo", ".git"), { recursive: true });
      mkdirSync(join(base, "plain"), { recursive: true });
      expect(checkOutputDir(join(base, "other-repo", "backups"), REPO).ok).toBe(false);
      expect(checkOutputDir(join(base, "plain", "backups"), REPO)).toEqual({ ok: true });
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});

describe("validatePassphrase", () => {
  it("accepts 12 characters or more", () => {
    expect(validatePassphrase("abcdefghijkl")).toEqual({ ok: true });
    expect(validatePassphrase("una frase larga con espacios")).toEqual({ ok: true });
  });

  it.each([
    ["too short", "abcdefghijk"],
    ["empty", ""],
    ["blank", "            "],
    ["a line break", "abcdefghijkl\nmnop"],
    ["spaces at the end", "abcdefghijkl "],
    ["undefined", undefined],
  ])("refuses %s", (_name, value) => {
    expect(validatePassphrase(value).ok).toBe(false);
  });

  it("never echoes the passphrase in the reason", () => {
    const result = validatePassphrase("short");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).not.toContain("short");
  });
});

describe("file names", () => {
  it("builds gym-<target>-<UTC timestamp>.dump.gpg", () => {
    expect(buildBackupFileName("dev", new Date("2026-11-16T09:30:05.123Z"))).toBe("gym-dev-20261116T093005Z.dump.gpg");
    expect(buildBackupFileName("qae", new Date("2026-01-02T03:04:05Z"))).toBe("gym-qae-20260102T030405Z.dump.gpg");
  });

  it("refuses an unknown target", () => {
    expect(() => buildBackupFileName("prod")).toThrow();
  });

  it("reads the target back from the name", () => {
    expect(targetOfFileName("gym-dev-20261116T093005Z.dump.gpg")).toBe("dev");
    expect(targetOfFileName("gym-qae-20261116T093005Z.dump.gpg")).toBe("qae");
    expect(targetOfFileName("gym-dev-20261116T093005Z.dump")).toBeNull();
    expect(targetOfFileName("../gym-dev-20261116T093005Z.dump.gpg")).toBeNull();
    expect(targetOfFileName("backup.dump.gpg")).toBeNull();
  });
});

describe("parseRestoreList", () => {
  const list = [
    ";",
    "; Archive created at 2026-11-16 09:30:05 UTC",
    "; Entries: 4",
    ";",
    "225; 1259 16458 TABLE public workouts postgres",
    "226; 1259 16470 TABLE public foods postgres",
    "227; 1259 16480 TABLE auth users supabase_auth_admin",
    "4100; 0 16458 TABLE DATA public workouts postgres",
  ].join("\n");

  it("counts the entries and names the tables of one schema, sorted", () => {
    expect(parseRestoreList(list, "public")).toEqual({ entries: 4, declared: 4, tables: ["foods", "workouts"] });
    expect(parseRestoreList(list, "auth").tables).toEqual(["users"]);
  });

  it("reports an archive that holds fewer entries than it declares", () => {
    const result = parseRestoreList(list.split("\n").slice(0, 6).join("\n"));
    expect(result.declared).toBe(4);
    expect(result.entries).toBe(2);
  });
});

describe("redact", () => {
  it("removes the password, the user, the host, URLs and project refs", () => {
    const env = { PGPASSWORD: "topsecret", PGUSER: `postgres.${DEV}`, PGHOST: "aws-0-eu-west-1.pooler.supabase.com" };
    const text = `connection to server at aws-0-eu-west-1.pooler.supabase.com failed for postgres.${DEV}, password topsecret, see postgresql://u:p@h/db and ${QAE}`;
    const out = redact(text, env);
    expect(out).not.toMatch(/topsecret|aws-0|pooler|postgresql:|xpaontsjxzwanacezqhl|yhfhjhozonrofpcjyzqn/);
  });
});
