import { X509Certificate } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { drizzleCredentials, SUPABASE_CA_FILE, supabaseTls } from "../scripts/tls.mjs";

// Encryption in transit (issue 47, ADR 0049)

const REPO = join(import.meta.dirname, "../../..");
const HOSTED = "postgresql://postgres.abc:p%40ss@aws-0-eu-central-1.pooler.supabase.com:5432/postgres";

/** Scripts that only reach a database on this machine, each one refuses any other host */
const LOCAL_ONLY = ["admin-concurrency.mjs", "exercise-concurrency.mjs", "export-timing.mjs"];

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(ts|tsx|mjs)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe("the Supabase root certificate", () => {
  it("is the pinned one, a change needs a review of this line", () => {
    const cert = new X509Certificate(readFileSync(SUPABASE_CA_FILE));
    expect(cert.fingerprint256).toBe("80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA");
    expect(cert.ca).toBe(true);
  });

  it("is verified, never skipped", () => {
    expect(supabaseTls().rejectUnauthorized).toBe(true);
    expect(supabaseTls().ca).toContain("BEGIN CERTIFICATE");
  });
});

describe("drizzleCredentials", () => {
  it("gives a hosted database separate fields with verified TLS, also when the URL asks to disable it", () => {
    for (const url of [HOSTED, `${HOSTED}?sslmode=disable`]) {
      expect(drizzleCredentials(url)).toEqual({ host: "aws-0-eu-central-1.pooler.supabase.com", port: 5432, user: "postgres.abc", password: "p@ss", database: "postgres", ssl: supabaseTls() });
    }
  });

  it.each(["localhost", "127.0.0.1", "[::1]"])("leaves %s without TLS", (host) => {
    const url = `postgres://postgres@${host}:5432/postgres`;
    expect(drizzleCredentials(url)).toEqual({ url });
  });

  it("does not take a ?host= behind a loopback name for this machine", () => {
    expect(drizzleCredentials("postgres://u@localhost/postgres?host=db.example.com")).toHaveProperty("ssl");
  });

  it.each(["postgres://u:pa#ss@db.example.com/postgres", "postgres://u:pa%zz@db.example.com/postgres"])("refuses a password that is not encoded, without echoing it", (url) => {
    expect(() => drizzleCredentials(url)).toThrow(/percent encode/);
    expect(() => drizzleCredentials(url)).not.toThrow(/pa[#%]/);
  });

  it("is what the config of drizzle-kit uses", () => {
    expect(readFileSync(join(REPO, "packages/db/drizzle.config.ts"), "utf8")).toContain("dbCredentials: drizzleCredentials(url)");
  });

  it("does not take a look alike host for this machine", () => {
    expect(drizzleCredentials("postgres://u@localhost.example.com/postgres")).toHaveProperty("ssl");
  });
});

describe("no code weakens TLS", () => {
  const files = [join(REPO, "apps/web/src"), join(REPO, "packages/db/src"), join(REPO, "packages/db/scripts"), join(REPO, "packages/shared/src"), join(REPO, "apps/web/e2e"), join(REPO, "scripts")].flatMap(sources);
  files.push(join(REPO, "packages/db/drizzle.config.ts"), join(REPO, "apps/web/next.config.mjs"), join(REPO, "apps/web/playwright.config.ts"));

  it("has no switch that turns off the checks", () => {
    const weak = /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED|checkServerIdentity|ssl\s*:\s*(false|["'](require|prefer|allow|disable)["'])|sslmode=(disable|allow|prefer|require)|PGSSLMODE\s*[:=]\s*["'](disable|allow|prefer|require)/;
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((file) => weak.test(readFileSync(file, "utf8"))).map((file) => relative(REPO, file))).toEqual([]);
  });

  it("opens every connection of the scripts with the pinned root, except to this machine", () => {
    const dir = join(REPO, "packages/db/scripts");
    let checked = 0;
    for (const file of sources(dir)) {
      const name = relative(dir, file);
      if (LOCAL_ONLY.includes(name)) continue;
      // Every call, also with `await`, `return` or split over lines. The local copy of restore-check connects through a socket folder
      for (const [call] of readFileSync(file, "utf8").matchAll(/(?<![\\/])\bpostgres\(\s*(?!ql\))[^;]*;/g)) {
        if (/^postgres\(\s*\{\s*host: dir,/.test(call)) continue;
        expect(call, name).toContain("ssl: supabaseTls()");
        checked += 1;
      }
    }
    // audit, e2e-common, erasures-export and restore-check
    expect(checked).toBeGreaterThanOrEqual(4);
  });
});

describe("no mixed content", () => {
  it("the web app loads nothing over plain http from another host", () => {
    const files = [join(REPO, "apps/web/src"), join(REPO, "apps/web/messages"), join(REPO, "packages/shared/src")].flatMap((dir) => sources(dir));
    // http:// is only for this machine, and for XML namespaces, which are names and are never fetched
    const remote = /["'`(=]http:\/\/(?!localhost|127\.0\.0\.1|\[::1\]|www\.w3\.org|\$\{)[a-z0-9]/i;
    expect(files.filter((file) => remote.test(readFileSync(file, "utf8"))).map((file) => relative(REPO, file))).toEqual([]);
  });
});
