import assert from "node:assert/strict";
import { test } from "node:test";
import { atLeast } from "./check-node-version.mjs";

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
