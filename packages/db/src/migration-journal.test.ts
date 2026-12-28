import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Issue 240. The migrator of Drizzle applies a migration only when its `when` is newer than the newest one the database already has,
// so a migration dated before an earlier one is skipped without an error on a database that is up to date.

type Entry = { idx: number; when: number; tag: string };

const journal = JSON.parse(readFileSync(fileURLToPath(new URL("../drizzle/meta/_journal.json", import.meta.url)), "utf8")) as { entries: Entry[] };

// Already applied to the real databases with this date, so it stays as it is
const APPLIED_OUT_OF_ORDER = ["0049_auth_throttle"];

describe("the migration journal", () => {
  it("lists the migrations in the order of their number", () => {
    expect(journal.entries.map((entry) => entry.idx)).toEqual(journal.entries.map((_, position) => position));
  });

  it("dates every migration after all the earlier ones", () => {
    const late = journal.entries.filter((entry, position) => journal.entries.slice(0, position).some((earlier) => earlier.when >= entry.when));
    expect(late.map((entry) => entry.tag)).toEqual(APPLIED_OUT_OF_ORDER);
  });
});
