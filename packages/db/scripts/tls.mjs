/* global URL */
// TLS for every connection to a hosted database (issue 47, ADR 0049): encrypted, the certificate chain must end in the Supabase root kept
// in this repository, and the host name must match. The certificate is public. Its fingerprint is pinned in src/tls.test.ts.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const SUPABASE_CA_FILE = fileURLToPath(new URL("../certs/supabase-prod-ca-2021.crt", import.meta.url));

/** The `ssl` option of postgres.js. It never falls back to an unverified or plain connection */
export const supabaseTls = () => ({ ca: readFileSync(SUPABASE_CA_FILE, "utf8"), rejectUnauthorized: true });

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The credentials of drizzle-kit. With the `url` form drizzle-kit drops the `ssl` option, so a hosted database gets the separate fields.
 * Only a database on this machine connects without TLS
 */
export function drizzleCredentials(text) {
  let url;
  let user;
  let password;
  let database;
  try {
    url = new URL(text);
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
    database = decodeURIComponent(url.pathname.replace(/^\//, "")) || "postgres";
  } catch {
    // Never the original error: it can hold the URL
    throw new Error("DATABASE_URL cannot be parsed, percent encode the special characters of the password");
  }
  // A ?host= in the URL wins over its host name, so it must not pass as this machine
  if (LOOPBACK.has(url.hostname) && !url.searchParams.has("host")) return { url: text };
  return { host: url.hostname, port: Number(url.port || 5432), user, password, database, ssl: supabaseTls() };
}
