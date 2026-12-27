import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkRegressionTest } from "./check-regression-test.mjs";

const code = "apps/web/src/lib/a.ts";
const spec = "apps/web/src/lib/a.test.ts";
const run = (over) => checkRegressionTest({ labels: "type: security,area: web", changed: [code], written: over.changed ?? [code], ...over });
const script = fileURLToPath(new URL("./check-regression-test.mjs", import.meta.url));

test("fails a security change to code without a test", () => {
  assert.ok(run({}));
  assert.ok(run({ changed: ["packages/db/drizzle/0099_policy.sql"] }));
  assert.ok(run({ changed: ["apps/web/next.config.ts"] }));
});

test("applies to a fix(security) title without the label", () => {
  assert.ok(run({ labels: "type: bug", title: "fix(security): a / b" }));
});

test("accepts a test that is added or changed", () => {
  assert.equal(run({ changed: [code, spec] }), null);
  assert.equal(run({ changed: [code, "apps/web/e2e/05-consent.spec.ts"] }), null);
});

test("does not count test support files as code", () => {
  assert.equal(run({ changed: ["packages/db/src/testing/access-matrix.ts", "apps/web/vitest.config.ts", "apps/web/src/test-setup.ts"] }), null);
});

test("on a real repository, a test only moved or removed does not count", () => {
  const dir = mkdtempSync(join(tmpdir(), "regression-"));
  const git = (...args) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  const src = join(dir, "apps/web/src");
  const commit = () => {
    git("add", "-A");
    git("commit", "-qm", "c");
    return git("rev-parse", "HEAD");
  };
  const status = (base, head) => spawnSync(process.execPath, [script], { cwd: dir, env: { ...process.env, BASE_SHA: base, HEAD_SHA: head, LABELS: "type: security", PR_TITLE: "fix: a", PR_BODY: "" } }).status;
  try {
    git("init", "-q");
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, "a.ts"), "export const a = 1;\n");
    writeFileSync(join(src, "a.test.ts"), "// a test\n");
    const base = commit();
    writeFileSync(join(src, "a.ts"), "export const a = 2;\n");
    renameSync(join(src, "a.test.ts"), join(src, "b.test.ts"));
    assert.equal(status(base, commit()), 1);
    rmSync(join(src, "b.test.ts"));
    assert.equal(status(base, commit()), 1);
    writeFileSync(join(src, "c.test.ts"), "// a new test\n");
    assert.equal(status(base, commit()), 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("accepts a written reason, not an empty one", () => {
  assert.equal(run({ body: "## Pruebas\n\n* Sin prueba de regresión: solo cambia un ajuste del panel" }), null);
  assert.equal(run({ body: "No regression test: the change is a dashboard setting" }), null);
  assert.ok(run({ body: "* No regression test:\n* Other line of the body" }));
});

test("ignores other pull requests, docs and dependency changes", () => {
  assert.equal(run({ labels: "type: feature", title: "feat(web): a / b" }), null);
  assert.equal(run({ changed: ["docs/security.md", "package.json", "pnpm-lock.yaml"] }), null);
});
