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
 * Supabase Storage against ADR 0039 (issue 40): no bucket is public and, while the app stores no files, storage.objects has no policy,
 * so a private bucket cannot be opened by one. It reads only the configuration, never a file. It fails when the table is missing,
 * when this role cannot read it or when row level security would hide rows, so an empty read cannot pass.
 */
export async function readBuckets(sql) {
  // Looked up in pg_catalog first: to_regclass and a select without the rights would abort the transaction of the whole audit
  const [found] = await sql`
    select has_schema_privilege(n.oid, 'USAGE') and has_table_privilege(c.oid, 'SELECT') as allowed, row_security_active(c.oid) as hidden
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'storage' and c.relname = 'buckets'`;
  const table = { present: Boolean(found), allowed: found?.allowed ?? false, hidden: found?.hidden ?? null };
  if (!table.present || !table.allowed || table.hidden) return judgeBuckets(table, [], []);
  const buckets = await sql`select id, public from storage.buckets order by id`;
  const policies = await sql`select policyname from pg_catalog.pg_policies where schemaname = 'storage' and tablename = 'objects' order by 1`;
  return judgeBuckets(table, buckets, policies);
}

export function judgeBuckets(table, buckets, policies) {
  const row = (status, detail) => ({ check_id: "n_storage_buckets_private", status, detail });
  if (!table?.present) return row("fail", "the table storage.buckets does not exist");
  if (!table.allowed) return row("fail", "this role has no right to read storage.buckets");
  if (table.hidden) return row("fail", "row level security hides the buckets from this role");
  const names = (values) => values.slice(0, 10).map((value) => String(value).replace(/[\p{Cc}|]/gu, "?")).join(", ");
  // Only an explicit false is private
  const open = buckets.filter((bucket) => bucket.public !== false).map((bucket) => bucket.id);
  const detail =
    `buckets ${buckets.length}, public ${open.length}${open.length ? ` (${names(open)})` : ""}, ` +
    `object policies ${policies.length}${policies.length ? ` (${names(policies.map((policy) => policy.policyname))})` : ""}`;
  return row(open.length || policies.length ? "fail" : "pass", detail);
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
