/* global process, setTimeout, clearTimeout */
// The two pipelines of the backup scripts, written so that no child can wait forever for another one (issue 227, review of PR 228).
// Kept apart from backup.mjs and verify.mjs so a test can run them with a synthetic producer and consumer.
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { feedPassphrase } from "./backup-common.mjs";

// How long pg_dump may take to exit after gpg already read everything, before it is killed so no child waits forever
const DRAIN_GRACE_MS = 60_000;

const exited = (child) =>
  new Promise((res) => {
    child.on("error", (error) => res({ code: -1, error }));
    child.on("close", (code) => res({ code }));
  });

const tail = (text, lines = 5) => String(text).trim().split("\n").slice(-lines).join("\n");

/**
 * producer (pg_dump) | gpg --symmetric --output <partialPath>. Returns { ok, producerCode, gpgCode, producerErr, gpgErr }.
 * If gpg dies first the producer is killed (it would block on a full pipe), if the producer fails gpg is ended, and in every failure and
 * on SIGINT or SIGTERM the .partial file is removed. The caller renames it only when ok is true: an orphan .partial is never a backup
 */
export async function runEncryptPipeline({ producer, gpg, partialPath, passphrase }) {
  const dump = spawn(producer.cmd, producer.args, { env: producer.env, stdio: ["ignore", "pipe", "pipe"] });
  const encrypt = spawn(gpg.cmd, gpg.args, { env: gpg.env, stdio: ["pipe", "ignore", "pipe"] });
  let dumpErr = "";
  let gpgErr = "";
  dump.stderr.on("data", (d) => (dumpErr += d));
  encrypt.stderr.on("data", (d) => (gpgErr += d));
  encrypt.stdin.on("error", () => {});
  dump.stdout.on("error", () => {});
  const onSignal = (signal) => {
    dump.kill();
    encrypt.kill();
    try {
      rmSync(partialPath, { force: true });
    } catch {
      // EBUSY or EPERM while gpg still holds the file: the exit code below must not change
    }
    process.exit(signal === "SIGINT" ? 130 : 143);
  };
  const handlers = ["SIGINT", "SIGTERM"].map((signal) => {
    const handler = () => onSignal(signal);
    process.on(signal, handler);
    return [signal, handler];
  });

  feedPassphrase(encrypt.stdin, passphrase, false);
  dump.stdout.pipe(encrypt.stdin);

  const dumpDone = exited(dump).then((end) => {
    if (end.code !== 0) encrypt.stdin.end();
    return end;
  });
  let grace;
  const gpgDone = exited(encrypt).then((end) => {
    if (dump.exitCode === null && !dump.killed) {
      if (end.code !== 0) dump.kill();
      // gpg ended well, so it saw the end of the data: pg_dump closed its output and is still closing its connection. Let it finish
      else grace = setTimeout(() => dump.kill(), DRAIN_GRACE_MS);
    }
    return end;
  });
  const [dumpEnd, gpgEnd] = await Promise.all([dumpDone, gpgDone]);
  clearTimeout(grace);
  for (const [signal, handler] of handlers) process.removeListener(signal, handler);

  const ok = dumpEnd.code === 0 && gpgEnd.code === 0;
  if (!ok) rmSync(partialPath, { force: true });
  return { ok, producerCode: dumpEnd.code, gpgCode: gpgEnd.code, producerErr: tail(dumpErr), gpgErr: tail(gpgErr) };
}

/**
 * gpg --decrypt | consumer (pg_restore --list). The consumer may exit after reading only the table of contents; gpg is still drained to the
 * end, because only a gpg that finished with exit 0 proves the whole file is intact (the integrity check is at the end of the stream).
 * Returns { ok, gpgCode, consumerCode, out, consumerErr, gpgErr }. ok means both exit codes were 0
 */
export async function runDecryptPipeline({ gpg, consumer, passphrase, errLines = 2 }) {
  const decrypt = spawn(gpg.cmd, gpg.args, { env: gpg.env, stdio: ["pipe", "pipe", "pipe"] });
  const list = spawn(consumer.cmd, consumer.args, { env: consumer.env, stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  let consumerErr = "";
  let gpgErr = "";
  list.stdout.on("data", (d) => (out += d));
  list.stderr.on("data", (d) => (consumerErr += d));
  decrypt.stderr.on("data", (d) => (gpgErr += d));
  decrypt.stdin.on("error", () => {});
  list.stdin.on("error", () => {});

  let consumerAlive = true;
  const consumerDone = exited(list).then((end) => {
    consumerAlive = false;
    decrypt.stdout.resume();
    return end;
  });
  decrypt.stdout.on("data", (chunk) => {
    if (!consumerAlive) return;
    if (!list.stdin.write(chunk)) {
      decrypt.stdout.pause();
      list.stdin.once("drain", () => decrypt.stdout.resume());
    }
  });
  decrypt.stdout.on("end", () => {
    if (consumerAlive) list.stdin.end();
  });

  feedPassphrase(decrypt.stdin, passphrase, true);
  const [gpgEnd, consumerEnd] = await Promise.all([exited(decrypt), consumerDone]);
  return { ok: gpgEnd.code === 0 && consumerEnd.code === 0, gpgCode: gpgEnd.code, consumerCode: consumerEnd.code, out, consumerErr: tail(consumerErr, errLines), gpgErr: tail(gpgErr, 2) };
}
