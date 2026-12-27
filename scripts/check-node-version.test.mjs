import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { atLeast, MIN_NODE, verdict } from "./check-node-version.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const major = MIN_NODE.split(".")[0];

test("accepts the minimum and anything above it", () => {
  assert.equal(atLeast("24.22.1", "24.22.1"), true);
  assert.equal(atLeast("24.22.2", "24.22.1"), true);
  assert.equal(atLeast("24.23.0", "24.22.1"), true);
  assert.equal(atLeast("v26.13.0", "24.22.1"), true);
});

test("refuses anything below the minimum", () => {
  assert.equal(atLeast("24.22.0", "24.22.1"), false);
  assert.equal(atLeast("24.19.0", "24.22.1"), false);
  assert.equal(atLeast("22.23.4", "24.22.1"), false);
});

test("compares numbers, not text", () => {
  assert.equal(atLeast("24.9.0", "24.22.1"), false);
  assert.equal(atLeast("24.100.0", "24.22.1"), true);
});

test("refuses a version that cannot be read", () => {
  assert.equal(atLeast("not-a-version", "24.22.1"), false);
});

test("the December 2026 security release is the floor", () => {
  assert.equal(atLeast("24.24.0", "24.24.0"), true);
  assert.equal(atLeast("24.25.0", "24.24.0"), true);
  assert.equal(atLeast("24.23.0", "24.24.0"), false);
  assert.equal(atLeast("24.22.3", "24.24.0"), false);
});

test("the floor, the engines, the workflows and the setup docs name the same Node line", () => {
  assert.ok(/^\d+\.\d+\.\d+$/.test(MIN_NODE));
  for (const file of ["package.json", "apps/web/package.json"]) {
    assert.equal(JSON.parse(read(file)).engines.node, `${major}.x`, file);
  }
  for (const file of [".github/workflows/ci.yml", ".github/workflows/security.yml"]) {
    const text = read(file);
    assert.ok(new RegExp(`node-version: ${major}\\s`).test(text), file);
    assert.ok(/node scripts\/check-node-version\.mjs/.test(text), file);
  }
  for (const file of ["docs/setup.md", "docs/setup.es.md"]) {
    assert.ok(read(file).includes(`hoy ${MIN_NODE}`) || read(file).includes(`now ${MIN_NODE}`), `${file} states the floor ${MIN_NODE}`);
  }
});

test("the CI check stops on an old Node, the report for the Vercel build only warns", () => {
  const old = verdict("24.22.3", "24.24.0", false);
  assert.equal(old.code, 1);
  assert.ok(old.message.includes("24.22.3") && old.message.includes("24.24.0"));
  const warned = verdict("24.22.3", "24.24.0", true);
  assert.equal(warned.code, 0);
  assert.ok(warned.message.startsWith("WARNING: Node.js 24.22.3 is below the minimum 24.24.0"));
  assert.ok(warned.message.endsWith("The build continues."));
  assert.deepEqual(verdict("24.24.0", "24.24.0", false), { code: 0, message: null });
  assert.deepEqual(verdict("24.24.0", "24.24.0", true), { code: 0, message: null });
});

test("the report mode prints the exact version and exits clean", () => {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL("./check-node-version.mjs", import.meta.url)), "--report"], { encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.ok(run.stdout.includes(`Node.js ${process.versions.node} (minimum ${MIN_NODE})`));
});

test("every build runs the report first, without cache and hashing only its own script, so the Vercel log shows the version of that build and no other file busts the cache", () => {
  const turbo = JSON.parse(read("turbo.json"));
  assert.equal(turbo.tasks["//#node-version:report"].cache, false);
  assert.deepEqual(turbo.tasks["//#node-version:report"].inputs, ["$TURBO_ROOT$/scripts/check-node-version.mjs"]);
  assert.ok(turbo.tasks.build.dependsOn.includes("//#node-version:report"));
  assert.equal(JSON.parse(read("package.json")).scripts["node-version:report"], "node scripts/check-node-version.mjs --report");
  // The CI check keeps its own name and never gets the flag
  assert.equal(JSON.parse(read("package.json")).scripts["node-version"], undefined);
  for (const file of [".github/workflows/ci.yml", ".github/workflows/security.yml"]) {
    assert.ok(!/check-node-version\.mjs\s+--report/.test(read(file)), file);
  }
});

test("the setup docs say that the Vercel build log shows the Node version", () => {
  assert.ok(read("docs/setup.md").includes("//#node-version:report"));
  assert.ok(read("docs/setup.es.md").includes("//#node-version:report"));
});

test("the report task hashes only its own script, so a change in docs does not rebuild anything", () => {
  const run = spawnSync("pnpm exec turbo run build --dry=json --filter=@gym/shared", {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    encoding: "utf8",
    shell: true,
    env: { ...process.env, TURBO_TELEMETRY_DISABLED: "1", DO_NOT_TRACK: "1" },
  });
  assert.equal(run.status, 0, run.stderr);
  const plan = JSON.parse(run.stdout.slice(run.stdout.indexOf("{")));
  const task = plan.tasks.find((item) => item.taskId === "//#node-version:report");
  assert.ok(task, "the report task is part of the build graph");
  // Turbo always adds the package.json and the turbo.json of the root, a change in the wiring must rebuild. Nothing else may count
  assert.deepEqual(Object.keys(task.inputs).sort(), ["package.json", "scripts/check-node-version.mjs", "turbo.json"]);
  assert.ok(plan.tasks.find((item) => item.taskId === "@gym/shared#build").dependencies.includes("//#node-version:report"));
});
