import { spawnSync } from "node:child_process";
import { join } from "node:path";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { checkLocalOptions, checkLocalUrl } from "../scripts/local-only.mjs";

// The guard of the scripts that delete users (admin-concurrency.mjs and exercise-concurrency.mjs). A host check on the text of the URL
// was bypassed with `?host=`: the text said localhost and the driver connected to the host of the query string.

describe("checkLocalUrl", () => {
  it.each(["postgres://postgres@localhost:54329/postgres", "postgresql://postgres@127.0.0.1/postgres", "postgres://u:p@localhost/db"])("accepts %s", (url) => {
    expect(checkLocalUrl(url)).toEqual({ ok: true });
  });

  it.each([
    ["a remote host", "postgres://postgres@db.example.com:5432/postgres"],
    ["a Supabase pooler", "postgres://postgres.abc:pw@aws-0-eu.pooler.supabase.com:5432/postgres"],
    ["the host in the query string", "postgres://postgres@localhost/postgres?host=db.example.com"],
    ["the host in the query string, different case", "postgres://postgres@localhost/postgres?HOST=db.example.com"],
    ["hostaddr in the query string", "postgres://postgres@localhost/postgres?hostaddr=203.0.113.9"],
    ["a port in the query string", "postgres://postgres@localhost/postgres?port=5432"],
    ["an empty query string", "postgres://postgres@localhost/postgres?"],
    ["a fragment", "postgres://postgres@localhost/postgres#x"],
    ["a host that only starts with localhost", "postgres://postgres@localhost.example.com/postgres"],
    ["an ipv6 address", "postgres://postgres@[::1]/postgres"],
    ["another protocol", "http://localhost/postgres"],
    ["text that is not a URL", "not a url"],
    ["an empty text", ""],
  ])("refuses %s", (_label, url) => {
    expect(checkLocalUrl(url).ok).toBe(false);
  });
});

describe("checkLocalOptions, on what the driver parsed", () => {
  const parsed = (url: string) => postgres(url, { max: 1, connect_timeout: 1 }).options;

  it("accepts the host the driver will use when it is local", () => {
    expect(checkLocalOptions(parsed("postgres://postgres@localhost:54329/postgres"))).toEqual({ ok: true });
    expect(checkLocalOptions(parsed("postgres://postgres@127.0.0.1/postgres"))).toEqual({ ok: true });
  });

  it("refuses the host of a query string even when the text says localhost (the bypass this guard exists for)", () => {
    const options = parsed("postgres://postgres@localhost/postgres?host=db.example.com");
    expect(String(options.host)).toContain("db.example.com");
    expect(checkLocalOptions(options).ok).toBe(false);
  });

  it("refuses a list that holds one remote host, and no host at all", () => {
    expect(checkLocalOptions({ host: ["localhost", "db.example.com"] }).ok).toBe(false);
    expect(checkLocalOptions({ host: [] }).ok).toBe(false);
    expect(checkLocalOptions({}).ok).toBe(false);
    expect(checkLocalOptions(undefined).ok).toBe(false);
  });
});

describe("the scripts", () => {
  const run = (script: string, url: string | undefined) =>
    spawnSync(process.execPath, [join(import.meta.dirname, "..", "scripts", script)], { env: { ...process.env, CONCURRENCY_DATABASE_URL: url ?? "" }, encoding: "utf8", timeout: 20000 });

  it.each(["exercise-concurrency.mjs", "admin-concurrency.mjs"])("%s exits with 2 and connects to nothing for a URL with a query string", (script) => {
    const result = run(script, "postgres://postgres@localhost:1/postgres?host=db.example.com");
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/Refusing to run: the URL has a query string/);
  });

  it.each(["exercise-concurrency.mjs", "admin-concurrency.mjs"])("%s exits with 2 for a remote host and for no URL", (script) => {
    expect(run(script, "postgres://postgres@db.example.com/postgres").status).toBe(2);
    expect(run(script, undefined).status).toBe(2);
  });
});
