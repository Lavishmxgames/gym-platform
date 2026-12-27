import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRegressionTest } from "./check-regression-test.mjs";

const code = "apps/web/src/lib/a.ts";
const spec = "apps/web/src/lib/a.test.ts";
const run = (over) => checkRegressionTest({ labels: "type: security,area: web", changed: [code], exists: () => true, ...over });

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

test("does not count a removed test", () => {
  assert.ok(run({ changed: [code, spec], exists: (file) => file !== spec }));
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
