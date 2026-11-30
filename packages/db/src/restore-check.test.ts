import { describe, expect, it } from "vitest";
import { judgeRestore, parseRestoreArgs, parseRestoreErrors, redactMessage, type RestoreSummary } from "../scripts/restore-common.mjs";

// The decisions of the restore check (issue 312). Fictitious data only: the check itself needs a local PostgreSQL and is run by hand.

describe("redactMessage", () => {
  it("keeps the names of database objects", () => {
    expect(redactMessage('role "dashboard_user" does not exist')).toBe('role "dashboard_user" does not exist');
    expect(redactMessage('duplicate key value violates unique constraint "users_pkey"')).toContain('"users_pkey"');
  });

  it.each([
    ['invalid input syntax for type uuid: "person@example.test"', "person@example.test"],
    ["invalid value 'a private note'", "private note"],
    ["Key (email)=(person@example.test) already exists", "person@example.test"],
    ['invalid input syntax for type json: "first line of a private note', "private note"],
    ['invalid input value: "knee "left" pain private"', "left"],
    ['column "knee pain private" is wrong', "private"],
    ["Key (note)=(a (private) note) already exists", "private"],
  ])("hides a value in %s", (message, value) => {
    expect(redactMessage(message)).not.toContain(value);
  });
});

describe("parseRestoreArgs", () => {
  it("takes one file and --compare", () => {
    expect(parseRestoreArgs(["--", "a.gpg"])).toEqual({ file: "a.gpg", compare: false });
    expect(parseRestoreArgs(["a.gpg", "--compare"])).toEqual({ file: "a.gpg", compare: true });
  });

  it.each([[[]], [["a.gpg", "--comapre"]], [["a.gpg", "-compare"]], [["a.gpg", "b.gpg"]], [["--compare"]]])("refuses %j", (args: string[]) => {
    expect(parseRestoreArgs(args)).toBeNull();
  });
});

describe("parseRestoreErrors", () => {
  it("keeps only the first line of each error and counts repeats", () => {
    const text = [
      'pg_restore: error: could not execute query: ERROR:  role "x" does not exist',
      "Command was: INSERT INTO t VALUES ('a private note');",
      'pg_restore: error: could not execute query: ERROR:  role "x" does not exist',
      "DETAIL: a private note",
      "pg_restore: warning: errors ignored on restore: 2",
    ].join("\n");
    expect(parseRestoreErrors(text)).toEqual([{ message: 'role "x" does not exist', count: 2 }]);
    expect(parseRestoreErrors("")).toEqual([]);
  });
});

describe("judgeRestore", () => {
  const summary = (change: Partial<RestoreSummary> = {}): RestoreSummary => ({
    tables: { "auth.users": 2, "public.profiles": 2, "auth.sessions": 1 },
    facts: { migrations: 48, policies: 10 },
    noRls: [],
    ...change,
  });

  it("accepts an equal copy, with and without a source", () => {
    expect(judgeRestore(summary())).toEqual({ problems: [], notes: [], compared: 0 });
    expect(judgeRestore(summary(), summary())).toEqual({ problems: [], notes: [], compared: 3 });
  });

  it.each(["auth.users", "auth.identities", "drizzle.__drizzle_migrations", "public.goals"])("fails when %s was not compared", (name) => {
    const copy = summary({ tables: { ...summary().tables, [name]: 0 } });
    const source = summary({ tables: Object.fromEntries(Object.entries(copy.tables).filter(([table]) => table !== name)) });
    const result = judgeRestore(copy, source);
    expect(result.problems).toEqual([`${name} was not compared: it is not in the source or cannot be read there`]);
    expect(result.compared).toBe(Object.keys(source.tables).length);
  });

  it("says that another table of auth was not compared", () => {
    const result = judgeRestore(summary({ tables: { ...summary().tables, "auth.instances": 0 } }), summary());
    expect(result).toEqual({ problems: [], notes: ["auth.instances was not compared: it is not in the source or cannot be read there"], compared: 3 });
  });

  it("notes a copy without accounts when there is no source", () => {
    expect(judgeRestore(summary({ tables: { "auth.users": 0, "public.profiles": 0 } })).notes).toHaveLength(1);
  });

  it("accepts an empty auth.users", () => {
    expect(judgeRestore(summary({ tables: { "auth.users": 0, "public.profiles": 0 } })).problems).toEqual([]);
  });

  it.each([
    ["no public table", { tables: { "auth.users": 1 } }],
    ["no auth.users", { tables: { "public.profiles": 1 } }],
    ["no migration", { facts: { migrations: 0 } }],
    ["a table without row level security", { noRls: ["profiles"] }],
  ])("refuses a copy with %s", (_name, change: Partial<RestoreSummary>) => {
    expect(judgeRestore(summary(change)).problems.length).toBeGreaterThan(0);
  });

  it("refuses other counts, missing or extra tables and other facts", () => {
    const rows = judgeRestore(summary({ tables: { "auth.users": 2, "public.profiles": 1, "auth.sessions": 1 } }), summary());
    expect(rows.problems).toEqual(["public.profiles: source 2, copy 1"]);
    expect(judgeRestore(summary(), summary({ tables: { ...summary().tables, "public.goals": 0 } })).problems).toEqual(["public.goals is in the source and not in the copy"]);
    expect(judgeRestore(summary({ tables: { ...summary().tables, "public.goals": 0 } }), summary()).problems).toEqual(["public.goals was not compared: it is not in the source or cannot be read there"]);
    expect(judgeRestore(summary({ facts: { migrations: 48, policies: 9 } }), summary()).problems).toEqual(["policies: source 10, copy 9"]);
  });

  it("only notes a difference in a table that changes by signing in", () => {
    const result = judgeRestore(summary(), summary({ tables: { ...summary().tables, "auth.sessions": 5 } }));
    expect(result).toEqual({ problems: [], notes: ["expected to change by itself, auth.sessions: source 5, copy 1"], compared: 3 });
  });
});
