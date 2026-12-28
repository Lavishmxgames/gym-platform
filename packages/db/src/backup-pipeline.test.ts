import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  TEST_PASSPHRASE_VAR,
  checkBackupDatabaseUrl,
  checkTestVarForTarget,
  childEnv,
  cloudFolderHint,
  feedPassphrase,
  findGpg,
  obtainPassphrase,
} from "../scripts/backup-common.mjs";
import { runDecryptPipeline, runEncryptPipeline } from "../scripts/backup-pipeline.mjs";

// The pipelines of the backup scripts run here with a synthetic producer and consumer (node itself) and the real gpg, without a database.
// They cover the deadlocks found in the review of PR 228. The tests are skipped on a machine with no gpg.
let gpg: string | null = null;
try {
  gpg = findGpg() as string;
} catch {
  gpg = null;
}
const GPG_BASE = ["--batch", "--no-tty", "--quiet", "--no-symkey-cache", "--pinentry-mode", "loopback", "--passphrase-fd", "0"];
const PASS = "a-throwaway-test-passphrase";
let dir = "";
const pass = () => Buffer.from(PASS);
const env = childEnv(process.env);

// A producer that writes `mb` megabytes of random bytes and exits with `code`
const producer = (mb: number, code = 0) => ({
  cmd: process.execPath,
  args: ["-e", `const c=require("crypto");let n=${mb};(function w(){while(n>0){n--;if(!process.stdout.write(c.randomBytes(1048576)))return process.stdout.once("drain",w);}process.exit(${code});})()`],
  env,
});
const encryptSpec = (out: string) => ({ cmd: gpg as string, args: ["--symmetric", "--cipher-algo", "AES256", "--compress-algo", "none", ...GPG_BASE, "--output", out], env });
const decryptSpec = (file: string) => ({ cmd: gpg as string, args: ["--decrypt", ...GPG_BASE, file], env });
// A consumer like pg_restore --list: it reads a little and exits, which breaks the pipe
const earlyConsumer = { cmd: process.execPath, args: ["-e", "process.stdin.once('data',()=>process.exit(0))"], env };
const drainConsumer = { cmd: process.execPath, args: ["-e", "process.stdin.resume();process.stdin.on('end',()=>process.exit(0))"], env };

describe.skipIf(gpg === null)("encrypt and decrypt pipelines", () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "backup-pipe-"));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("encrypts a payload over 1 MB and decrypts it although the consumer stops reading early", async () => {
    const file = join(dir, "big.gpg");
    const enc = await runEncryptPipeline({ producer: producer(3), gpg: encryptSpec(file), partialPath: file, passphrase: pass() });
    expect(enc.ok).toBe(true);
    expect(statSync(file).size).toBeGreaterThan(3 * 1048576);
    expect(readFileSync(file).subarray(0, 8).toString("latin1")).not.toContain("PGDMP");
    const early = await runDecryptPipeline({ gpg: decryptSpec(file), consumer: earlyConsumer, passphrase: pass() });
    expect(early.ok).toBe(true);
    const full = await runDecryptPipeline({ gpg: decryptSpec(file), consumer: drainConsumer, passphrase: pass() });
    expect(full.ok).toBe(true);
  });

  it("fails on a wrong passphrase", async () => {
    const file = join(dir, "wrong.gpg");
    await runEncryptPipeline({ producer: producer(2), gpg: encryptSpec(file), partialPath: file, passphrase: pass() });
    const result = await runDecryptPipeline({ gpg: decryptSpec(file), consumer: earlyConsumer, passphrase: Buffer.from("not-the-passphrase") });
    expect(result.ok).toBe(false);
    expect(result.gpgCode).not.toBe(0);
  });

  it("fails on a truncated big file, even if the consumer stopped early", async () => {
    const file = join(dir, "cut.gpg");
    await runEncryptPipeline({ producer: producer(3), gpg: encryptSpec(file), partialPath: file, passphrase: pass() });
    truncateSync(file, Math.floor(statSync(file).size / 2));
    const result = await runDecryptPipeline({ gpg: decryptSpec(file), consumer: earlyConsumer, passphrase: pass() });
    expect(result.ok).toBe(false);
    expect(result.gpgCode).not.toBe(0);
  });

  it("does not hang when gpg dies early: the producer is killed and no partial file stays", async () => {
    const bad = join(dir, "no-such-folder", "out.gpg");
    const endless = { cmd: process.execPath, args: ["-e", "const b=Buffer.alloc(1048576);(function w(){while(process.stdout.write(b));process.stdout.once('drain',w)})()"], env };
    const result = await runEncryptPipeline({ producer: endless, gpg: encryptSpec(bad), partialPath: bad, passphrase: pass() });
    expect(result.ok).toBe(false);
    expect(result.gpgCode).not.toBe(0);
    expect(existsSync(bad)).toBe(false);
  });

  // pg_dump closes its output before it closes its connection, so gpg can end first. Seen on the backup of gym-dev
  it("waits for a producer that exits after gpg already ended well", async () => {
    const file = join(dir, "slow-exit.gpg");
    const slowExit = { cmd: process.execPath, args: ["-e", "process.stdout.write('data',()=>setTimeout(()=>process.exit(0),1000))"], env };
    const quickConsumer = { cmd: process.execPath, args: ["-e", "process.stdin.once('data',()=>process.exit(0))"], env };
    const result = await runEncryptPipeline({ producer: slowExit, gpg: quickConsumer, partialPath: file, passphrase: pass() });
    expect(result).toMatchObject({ ok: true, producerCode: 0, gpgCode: 0 });
  });

  it("deletes the partial file when the producer fails", async () => {
    const file = join(dir, "failed.gpg");
    const result = await runEncryptPipeline({ producer: producer(1, 3), gpg: encryptSpec(file), partialPath: file, passphrase: pass() });
    expect(result.ok).toBe(false);
    expect(result.producerCode).toBe(3);
    expect(existsSync(file)).toBe(false);
  });

  it("does not hang when the producer cannot even start", async () => {
    const file = join(dir, "nostart.gpg");
    const result = await runEncryptPipeline({ producer: { cmd: join(dir, "does-not-exist"), args: [], env }, gpg: encryptSpec(file), partialPath: file, passphrase: pass() });
    expect(result.ok).toBe(false);
    expect(existsSync(file)).toBe(false);
  });
});

describe("feedPassphrase", () => {
  it("writes the passphrase and a line break to the stream and wipes the buffer", async () => {
    const chunks: Buffer[] = [];
    // copies the bytes when they arrive, like a pipe to a child process does
    const stream = new Writable({
      write(chunk: Buffer, _enc, done) {
        chunks.push(Buffer.from(chunk));
        done();
      },
    });
    const secret = Buffer.from("twelve-chars-or-more");
    feedPassphrase(stream, secret, true);
    await new Promise((r) => stream.on("finish", r));
    expect(Buffer.concat(chunks).toString()).toBe("twelve-chars-or-more\n");
    expect(secret.every((byte) => byte === 0)).toBe(true);
  });
});

describe("obtainPassphrase with the test variable", () => {
  let tmp = "";
  const saved = process.env[TEST_PASSPHRASE_VAR];
  afterEach(() => {
    if (saved === undefined) delete process.env[TEST_PASSPHRASE_VAR];
    else process.env[TEST_PASSPHRASE_VAR] = saved;
    if (tmp) rmSync(tmp, { recursive: true, force: true });
    tmp = "";
  });
  const withFile = (text: string) => {
    tmp = mkdtempSync(join(tmpdir(), "backup-pp-"));
    const file = join(tmp, "pp.txt");
    writeFileSync(file, text);
    process.env[TEST_PASSPHRASE_VAR] = file;
  };

  it("reads the file for qae, without the BOM and the final line break", async () => {
    withFile("\uFEFFa-long-throwaway-phrase\r\n");
    const buf = await obtainPassphrase({ target: "qae", confirm: true });
    expect(buf.toString()).toBe("a-long-throwaway-phrase");
  });

  it("refuses the variable for dev and for an unknown target, without reading the file", async () => {
    withFile("a-long-throwaway-phrase");
    await expect(obtainPassphrase({ target: "dev", confirm: true })).rejects.toThrow(/only accepted for the qae target/);
    await expect(obtainPassphrase({ target: "prod", confirm: false })).rejects.toThrow();
  });

  it("applies the strength rule when a backup is created", async () => {
    withFile("short");
    await expect(obtainPassphrase({ target: "qae", confirm: true })).rejects.toThrow(/at least 12/);
    await expect(obtainPassphrase({ target: "qae", confirm: false })).resolves.toBeInstanceOf(Buffer);
  });

  it("guard of verify: the file name decides, a name that is not qae is refused", () => {
    const set = { [TEST_PASSPHRASE_VAR]: "x" };
    expect(checkTestVarForTarget(set, "qae").ok).toBe(true);
    expect(checkTestVarForTarget(set, "dev").ok).toBe(false);
    expect(checkTestVarForTarget(set, null).ok).toBe(false);
    expect(checkTestVarForTarget({}, "dev").ok).toBe(true);
  });
});

describe("environment, port and synced folders", () => {
  it("passes only the whitelisted variables to the children", () => {
    const out = childEnv({ PATH: "p", PGHOSTADDR: "1.2.3.4", PGSERVICE: "s", PGOPTIONS: "-c x", PGSSLROOTCERT: "c", DATABASE_URL: "u", BACKUP_TEST_PASSPHRASE_FILE: "f" }, { PGHOST: "h" });
    expect(out).toEqual({ PATH: "p", PGHOST: "h" });
  });

  it("refuses the transaction pooler port", () => {
    const url = "postgresql://postgres.yhfhjhozonrofpcjyzqn:pw@aws-0-eu-west-1.pooler.supabase.com:6543/postgres";
    const result = checkBackupDatabaseUrl(url, "qae");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("6543");
  });

  it.each([
    ["C:/Users/me/OneDrive/Backups/gym", "OneDrive"],
    ["C:/Users/me/OneDrive - Personal/gym", "OneDrive - Personal"],
    ["C:/Users/me/Dropbox/gym", "Dropbox"],
  ])("warns for %s", (path, name) => {
    expect(cloudFolderHint(path)).toBe(name);
  });

  it("does not warn for a local folder", () => {
    expect(cloudFolderHint("C:/Users/me/Backups/gym")).toBeNull();
  });
});
