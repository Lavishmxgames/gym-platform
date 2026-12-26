// Pure helpers of audit.mjs (issue 151, docs/catalog-audit.md). No network, no file access, so they are tested without a database.

/**
 * The catalog audit file wraps its one SELECT in its own transaction. The script opens the read only transaction itself, so the
 * control lines are removed here and only the SELECT is left. Anything else on those lines makes it throw: a changed file must not slip by.
 */
export function selectOnly(sqlText) {
  const lines = String(sqlText).split("\n");
  const kept = [];
  const control = [/^BEGIN READ ONLY;$/, /^SET LOCAL default_transaction_read_only = on;$/, /^SET LOCAL statement_timeout = '30s';$/, /^ROLLBACK;$/];
  let removed = 0;
  for (const line of lines) {
    if (control.some((re) => re.test(line.trim()))) {
      removed += 1;
      continue;
    }
    if (!line.trim().startsWith("--")) kept.push(line);
  }
  if (removed !== 4) throw new Error("audit-catalog.sql no longer has the expected four transaction lines");
  const text = kept.join("\n").trim().replace(/;$/, "");
  if (text.split("\n").some((line) => /^[^-]*;\s*$/.test(line))) throw new Error("audit-catalog.sql holds more than one statement");
  return text;
}

/**
 * Migrations of the repository against the ones the database recorded. The journal `when` of drizzle is the `created_at` it stores.
 * Missing in the database is a failure: the code can need a table or a function that is not there. Extra in the database is only information.
 */
export function judgeMigrations(journal, applied) {
  const entries = Array.isArray(journal?.entries) ? journal.entries : [];
  const seen = new Set(applied.map((row) => String(row.created_at)));
  const known = new Set(entries.map((entry) => String(entry.when)));
  const missing = entries.filter((entry) => !seen.has(String(entry.when))).map((entry) => entry.tag);
  const extra = applied.filter((row) => !known.has(String(row.created_at))).length;
  const detail = `repository ${entries.length}, database ${applied.length}, missing ${missing.length}${missing.length ? ` (${missing.slice(0, 10).join(", ")})` : ""}, unknown to the repository ${extra}`;
  return { check_id: "m_migrations_applied", status: entries.length > 0 && missing.length === 0 ? "pass" : "fail", detail };
}

/**
 * The real buckets of Supabase Storage against ADR 0039: none is public (issue 40). It reads only the configuration of the buckets,
 * never a file. It fails when the table is missing or when row level security would hide rows, so an empty read cannot pass.
 */
export async function readBuckets(sql) {
  const [table] = await sql`select to_regclass('storage.buckets') is not null as present, row_security_active(to_regclass('storage.buckets')) as hidden`;
  const buckets = table.present && !table.hidden ? await sql`select id, public from storage.buckets order by id` : [];
  return judgeBuckets(table, buckets);
}

export function judgeBuckets(table, buckets) {
  const fail = (detail) => ({ check_id: "n_storage_buckets_private", status: "fail", detail });
  if (!table?.present) return fail("the table storage.buckets does not exist");
  if (table.hidden) return fail("row level security hides the buckets from this role");
  // Only an explicit false is private
  const open = buckets.filter((bucket) => bucket.public !== false).map((bucket) => String(bucket.id).replace(/[\p{Cc}|]/gu, "?"));
  if (open.length) return fail(`buckets ${buckets.length}, public ${open.length} (${open.slice(0, 10).join(", ")})`);
  return { check_id: "n_storage_buckets_private", status: "pass", detail: `buckets ${buckets.length}, public 0` };
}

/** One line per check. Without detail only the id and the status, as the owner reports them (docs/catalog-audit.md, section 5) */
export function formatRows(rows, withDetail = false) {
  return rows.map((row) => (withDetail ? `${row.check_id}|${row.status}|${row.detail}` : `${row.check_id}|${row.status}`));
}

/** Failing checks, and whether the database looks like the wrong one: a0_scope_floor first, because every other check passes on an empty database */
export function summarize(rows) {
  const failed = rows.filter((row) => row.status === "fail").map((row) => row.check_id);
  return { failed, passed: rows.filter((row) => row.status === "pass").length, floorFailed: failed.includes("a0_scope_floor") };
}
