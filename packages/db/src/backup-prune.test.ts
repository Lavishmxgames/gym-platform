import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { planRetention } from "../scripts/backup-common.mjs";

// Retention of the encrypted backup files (docs/ransomware.md). Fake file names, fake content, nothing touches a database.
const name = (target: string, day: number) => `gym-${target}-202612${String(day).padStart(2, "0")}T093000Z.dump.gpg`;
const script = fileURLToPath(new URL("../scripts/backup-prune.mjs", import.meta.url));

describe("planRetention", () => {
  it("keeps the newest N of each target and lists the older ones", () => {
    const names = [1, 2, 3, 4, 5].flatMap((d) => [name("dev", d), name("qae", d)]);
    const plan = planRetention(names, 3);
    if (!plan.ok) throw new Error("expected a plan");
    expect(plan.keep.sort()).toEqual([3, 4, 5].flatMap((d) => [name("dev", d), name("qae", d)]).sort());
    expect(plan.remove.sort()).toEqual([1, 2].flatMap((d) => [name("dev", d), name("qae", d)]).sort());
  });

  it("never lists the newest copies, whatever the order of the input", () => {
    const plan = planRetention([name("dev", 9), name("dev", 1), name("dev", 5), name("dev", 7), name("dev", 3)], 3);
    if (!plan.ok) throw new Error("expected a plan");
    expect(plan.remove.sort()).toEqual([name("dev", 1), name("dev", 3)]);
    expect(plan.keep).toContain(name("dev", 9));
  });

  it("refuses to keep fewer than three", () => {
    for (const keep of [0, 1, 2, -1, 3.5, Number.NaN]) expect(planRetention([name("dev", 1)], keep).ok).toBe(false);
  });

  it("removes nothing when only 2 or 3 copies exist", () => {
    for (const n of [2, 3]) {
      const plan = planRetention(Array.from({ length: n }, (_, i) => name("dev", i + 1)), 3);
      if (!plan.ok) throw new Error("expected a plan");
      expect(plan.remove).toEqual([]);
    }
  });

  it("ignores a future or bogus time stamp so it cannot push out a real copy", () => {
    const future = "gym-dev-29991231T000000Z.dump.gpg";
    const plan = planRetention([future, name("dev", 1), name("dev", 2), name("dev", 3), name("dev", 4)], 3, new Date("2026-12-26T00:00:00Z"));
    if (!plan.ok) throw new Error("expected a plan");
    expect(plan.ignored).toEqual([future]);
    expect(plan.remove).toEqual([name("dev", 1)]);
  });

  it("ignores partial files, other names and paths", () => {
    const odd = [`${name("dev", 1)}.partial`, "notes.txt", "../gym-dev-20261201T093000Z.dump.gpg", "gym-prod-20261201T093000Z.dump.gpg", "gym-dev-20261201T093000Z.dump"];
    const plan = planRetention([...odd, name("dev", 2)], 3);
    if (!plan.ok) throw new Error("expected a plan");
    expect(plan.remove).toEqual([]);
    expect(plan.ignored.sort()).toEqual([...odd].sort());
  });
});

describe("backup-prune.mjs", () => {
  let dir = "";
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));
  const run = (...args: string[]) => spawnSync(process.execPath, [script, dir, ...args], { encoding: "utf8" });

  it("is a dry run by default and deletes nothing", () => {
    dir = mkdtempSync(join(tmpdir(), "prune-"));
    for (const d of [1, 2, 3, 4, 5]) writeFileSync(join(dir, name("dev", d)), "x");
    const result = run();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`would delete: ${name("dev", 1)}`);
    expect(result.stdout).toContain("dry run");
    for (const d of [1, 2, 3, 4, 5]) expect(existsSync(join(dir, name("dev", d)))).toBe(true);
  });

  it("with --apply deletes only the old backups and leaves the rest", () => {
    dir = mkdtempSync(join(tmpdir(), "prune-"));
    for (const d of [1, 2, 3, 4, 5]) writeFileSync(join(dir, name("dev", d)), "x");
    writeFileSync(join(dir, `${name("dev", 1)}.partial`), "x");
    writeFileSync(join(dir, "erasures.log"), "x");
    expect(run("--apply").status).toBe(0);
    expect(existsSync(join(dir, name("dev", 1)))).toBe(false);
    expect(existsSync(join(dir, name("dev", 2)))).toBe(false);
    for (const d of [3, 4, 5]) expect(existsSync(join(dir, name("dev", d)))).toBe(true);
    expect(existsSync(join(dir, `${name("dev", 1)}.partial`))).toBe(true);
    expect(existsSync(join(dir, "erasures.log"))).toBe(true);
  });

  it("refuses --keep below three and deletes nothing", () => {
    dir = mkdtempSync(join(tmpdir(), "prune-"));
    for (const d of [1, 2, 3, 4]) writeFileSync(join(dir, name("dev", d)), "x");
    const result = run("--keep", "1", "--apply");
    expect(result.status).not.toBe(0);
    for (const d of [1, 2, 3, 4]) expect(existsSync(join(dir, name("dev", d)))).toBe(true);
  });

  it("never deletes a folder named like a backup", () => {
    dir = mkdtempSync(join(tmpdir(), "prune-"));
    for (const d of [2, 3, 4, 5]) writeFileSync(join(dir, name("dev", d)), "x");
    mkdirSync(join(dir, name("dev", 1)));
    expect(run("--apply").status).toBe(0);
    expect(existsSync(join(dir, name("dev", 1)))).toBe(true);
    expect(existsSync(join(dir, name("dev", 2)))).toBe(false);
  });

  it("never deletes through a link named like a backup", (ctx) => {
    dir = mkdtempSync(join(tmpdir(), "prune-"));
    const target = join(dir, "target.txt");
    writeFileSync(target, "x");
    for (const d of [2, 3, 4, 5]) writeFileSync(join(dir, name("dev", d)), "x");
    try {
      symlinkSync(target, join(dir, name("dev", 1)));
    } catch {
      ctx.skip();
    }
    expect(run("--apply").status).toBe(0);
    expect(existsSync(target)).toBe(true);
    expect(existsSync(join(dir, name("dev", 1)))).toBe(true);
  });

  it("counts dev and qae separately and ignores a future stamp", () => {
    dir = mkdtempSync(join(tmpdir(), "prune-"));
    for (const d of [1, 2, 3, 4]) writeFileSync(join(dir, name("dev", d)), "x");
    for (const d of [1, 2, 3]) writeFileSync(join(dir, name("qae", d)), "x");
    writeFileSync(join(dir, "gym-dev-29991231T000000Z.dump.gpg"), "x");
    expect(run("--apply").status).toBe(0);
    expect(existsSync(join(dir, name("dev", 1)))).toBe(false);
    for (const d of [2, 3, 4]) expect(existsSync(join(dir, name("dev", d)))).toBe(true);
    for (const d of [1, 2, 3]) expect(existsSync(join(dir, name("qae", d)))).toBe(true);
    expect(existsSync(join(dir, "gym-dev-29991231T000000Z.dump.gpg"))).toBe(true);
  });

  it("fails cleanly, with no stack trace, for a missing folder", () => {
    dir = mkdtempSync(join(tmpdir(), "prune-"));
    const result = spawnSync(process.execPath, [script, join(dir, "nope")], { encoding: "utf8" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("cannot read the folder");
    expect(result.stderr).not.toContain("    at ");
  });
});
