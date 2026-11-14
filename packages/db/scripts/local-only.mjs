/* global URL */
// The guard of the scripts that delete users (admin-concurrency.mjs, exercise-concurrency.mjs). They may only run against a throwaway
// PostgreSQL on this machine. A host check on the text of the URL is not enough: `?host=` (and `?hostaddr=`, `?port=`, `?options=` and
// so on) change where the driver connects after the check, so ANY query string or fragment is refused, and after the driver has parsed the
// URL the host and port it will really use are compared again. See packages/db/README.md.
export const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

/** Checks the text of the URL. Returns { ok: true } or { ok: false, reason } and never throws */
export function checkLocalUrl(text) {
  let url;
  try {
    url = new URL(String(text));
  } catch {
    return { ok: false, reason: "the URL cannot be parsed" };
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") return { ok: false, reason: "the URL is not a postgres:// URL" };
  if (url.search !== "" || url.searchParams.size > 0 || String(text).includes("?")) return { ok: false, reason: "the URL has a query string, which can change the host (?host=) and is refused" };
  if (url.hash !== "") return { ok: false, reason: "the URL has a fragment" };
  if (!LOCAL_HOSTS.includes(url.hostname)) return { ok: false, reason: `host "${url.hostname}" is not localhost or 127.0.0.1` };
  return { ok: true };
}

/** Checks what the driver parsed (postgres.js keeps hosts and ports as lists in sql.options). Call it before the first query */
export function checkLocalOptions(options) {
  const hosts = [].concat(options?.host ?? []);
  if (hosts.length === 0) return { ok: false, reason: "the driver has no host" };
  const bad = hosts.filter((host) => !LOCAL_HOSTS.includes(String(host)));
  if (bad.length > 0) return { ok: false, reason: `the driver would connect to "${bad.join(", ")}"` };
  return { ok: true };
}
