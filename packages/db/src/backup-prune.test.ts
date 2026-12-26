import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
});
