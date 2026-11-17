import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPairs } from "./check-docs-pairs.mjs";

const run = (files, names = Object.keys(files)) => checkPairs(names, (file) => files[file], (file) => file in files);

test("accepts a pair that links to each other on line 1", () => {
  const files = { "docs/a.md": "Español: [a.es.md](a.es.md)\n", "docs/a.es.md": "English: [a.md](a.md)\n" };
  assert.deepEqual(run(files), []);
});

test("accepts the link line after the title, within the first 5 lines", () => {
  const files = { "docs/adr/1.md": "# T\n\nEspañol: [1.es.md](1.es.md)\n", "docs/adr/1.es.md": "# T\n\nEnglish: [1.md](1.md)\n" };
  assert.deepEqual(run(files), []);
});

test("fails when the counterpart is missing", () => {
  assert.equal(run({ "docs/a.md": "x" }).length, 1);
});

test("fails when the link line is missing or too far down", () => {
  const files = { "docs/a.md": "1\n2\n3\n4\n5\nEspañol: [a.es.md](a.es.md)\n", "docs/a.es.md": "English: [a.md](a.md)\n" };
  assert.equal(run(files).length, 1);
});

test("fails when the link points to the wrong folder", () => {
  const files = { "docs/a.md": "Español: [a.es.md](../a.es.md)\n", "docs/a.es.md": "English: [a.md](a.md)\n" };
  assert.equal(run(files).length, 1);
});

test("ignores a byte order mark at the start", () => {
  const files = { "docs/a.md": "\uFEFFEspañol: [a.es.md](a.es.md)\n", "docs/a.es.md": "English: [a.md](a.md)\n" };
  assert.deepEqual(run(files), []);
});
