import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { shouldSkip } from "./vercel-ignore-build.mjs";

const SCRIPT = fileURLToPath(new URL("./vercel-ignore-build.mjs", import.meta.url));

/** A throwaway repository with one commit of code and one of documents */
function repo(t) {
  const dir = mkdtempSync(join(tmpdir(), "vercel-ignore-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" }).trim();
  const commit = (files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    git("add", "-A");
    git("commit", "-q", "--no-verify", "-m", "c");
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  const first = commit({ "apps/web/a.ts": "export const a = 1;\n" });
  return { dir, commit, first };
}

test("skips when only documents changed", (t) => {
  const { dir, commit, first } = repo(t);
  commit({ "docs/a.md": "a", "README.md": "b", "docs/examples/x.json": "{}", ".claude/agents/dev.md": "c", "packages/db/README.es.md": "d" });
  assert.equal(shouldSkip(first, dir), true);
});

test("builds when code, migrations or settings changed, also before a later document commit", (t) => {
  for (const path of ["apps/web/b.ts", "apps/web/public/help.md", "apps/web/src/content/a.md", "packages/db/drizzle/0001.sql", "apps/web/vercel.json", "pnpm-lock.yaml", "apps/web/docs/page.tsx"]) {
    const { dir, commit, first } = repo(t);
    commit({ [path]: "x" });
    commit({ "docs/a.md": "a" });
    assert.equal(shouldSkip(first, dir), false, path);
  }
});

test("builds when code moved into docs", (t) => {
  const { dir, commit, first } = repo(t);
  mkdirSync(join(dir, "docs"));
  renameSync(join(dir, "apps/web/a.ts"), join(dir, "docs/a.ts"));
  commit({});
  assert.equal(shouldSkip(first, dir), false);
});

test("builds on any doubt: first deployment, redeploy, unknown commit, not a sha, empty diff", (t) => {
  const { dir, commit, first } = repo(t);
  const second = commit({ "docs/a.md": "a" });
  for (const previous of [undefined, "", second, "0".repeat(40), "HEAD~1", "--output=x"]) assert.equal(shouldSkip(previous, dir), false, String(previous));
  assert.equal(shouldSkip(first, dir), true);
});

test("exits 0 to skip and 1 to build, also run from the folder of the app", (t) => {
  const { dir, commit, first } = repo(t);
  commit({ "docs/a.md": "a" });
  const run = (previous, environment = "preview") => spawnSync(process.execPath, [SCRIPT], { cwd: join(dir, "apps/web"), env: { PATH: process.env.PATH, VERCEL_ENV: environment, VERCEL_GIT_PREVIOUS_SHA: previous } }).status;
  assert.equal(run(first), 0);
  assert.equal(run(first, "production"), 1);
  assert.equal(run(""), 1);
});

test("builds on a rollback and when a shallow clone lacks the previous commit", (t) => {
  const { dir, commit, first } = repo(t);
  const code = commit({ "apps/web/b.ts": "x" });
  const clone = mkdtempSync(join(tmpdir(), "vercel-ignore-clone-"));
  t.after(() => rmSync(clone, { recursive: true, force: true }));
  execFileSync("git", ["clone", "-q", "--depth=1", pathToFileURL(dir).href, clone]);
  assert.equal(shouldSkip(first, clone), false);
  execFileSync("git", ["checkout", "-q", first], { cwd: dir });
  assert.equal(shouldSkip(code, dir), false);
});
