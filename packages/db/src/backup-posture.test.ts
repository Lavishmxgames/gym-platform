import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Data leak review (issue 41): backups stay encrypted with minimal access and a restore check exists. This reads the scripts as text,
// the behavior of the pieces has its own tests. The real restore on gym-QAE needs the owner's DATABASE_URL and is a checklist in docs/breach-response.md.

/** The script without its comments, so a word in a comment cannot trip or satisfy a check */
const script = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../scripts/${name}`, import.meta.url)), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const pkg = JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8")) as { scripts: Record<string, string> };

describe("backup posture", () => {
  const backup = script("backup.mjs");

  it("encrypts with gpg AES256 and never leaves a readable dump", () => {
    expect(backup).toContain('"--symmetric", "--cipher-algo", "AES256"');
    expect(backup).not.toMatch(/--file\b|-f\s|writeFileSync/);
    expect(backup).not.toMatch(/--no-passphrase|--passphrase\b(?!-fd)/);
  });

  it("gives the passphrase through standard input and the database password through the environment of one child", () => {
    expect(script("backup-common.mjs")).toContain('"--passphrase-fd", "0"');
    expect(script("backup-common.mjs")).toContain('"--no-symkey-cache"');
    expect(backup).not.toMatch(/PGPASSWORD\s*=|args:\s*\[[^\]]*password/i);
  });

  it("opens the folder and the file to the owner only", () => {
    expect(backup).toMatch(/mkdirSync\(outDir, \{ recursive: true, mode: 0o700 \}\)/);
    expect(backup).toMatch(/chmodSync\(finalPath, 0o600\)/);
  });

  it("makes every file the owner's only, also the partial one", () => {
    expect(backup).toMatch(/process\.umask\(0o077\)/);
    expect(backup.indexOf("process.umask(0o077)")).toBeLessThan(backup.indexOf("runEncryptPipeline({"));
  });

  it("refuses to write inside a repository", () => {
    expect(backup).toContain("checkOutputDir(outDir, REPO_ROOT)");
  });

  it("does not print connection data or the passphrase", () => {
    for (const { 1: args } of backup.matchAll(/console\.(?:log|error)\(([^;]*)\);/g)) {
      expect(args).not.toMatch(/urlText|passphrase|process\.env|DATABASE_URL/);
    }
  });

  it("has a restore check and a verify script wired in package.json", () => {
    expect(existsSync(fileURLToPath(new URL("../scripts/restore-check.mjs", import.meta.url)))).toBe(true);
    expect(pkg.scripts["db:restore:check"]).toContain("restore-check.mjs");
    expect(pkg.scripts["db:backup:verify"]).toContain("verify.mjs");
    expect(script("restore-check.mjs")).toMatch(/--no-owner|pg_restore/);
  });

  it("has a prune script that is a dry run unless --apply is given and reads no credentials", () => {
    const prune = script("backup-prune.mjs");
    expect(pkg.scripts["db:backup:prune"]).toContain("backup-prune.mjs");
    expect(prune).toMatch(/if \(apply\) for \(const name of plan\.remove\) unlinkSync/);
    expect(prune).not.toMatch(/process\.env|DATABASE_URL|passphrase|rmSync|rmdirSync/i);
  });
});
