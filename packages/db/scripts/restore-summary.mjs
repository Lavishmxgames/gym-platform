// What is counted in the restored copy and in the source (restore-check.mjs). Read only, names and counts, never a row.

const SCHEMAS = ["public", "auth", "drizzle"];

/** `sql` is a postgres.js client or transaction. Tables the role cannot read are left out */
export async function readSummary(sql) {
  const rows = await sql`
    SELECT n.nspname || '.' || c.relname AS name,
           (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::int AS rows
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND n.nspname IN ${sql(SCHEMAS)} AND has_table_privilege(c.oid, 'SELECT')
    ORDER BY 1`;
  const [facts] = await sql`
    SELECT
      (SELECT count(*)::int FROM drizzle.__drizzle_migrations) AS migrations,
      (SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public') AS policies,
      (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('app', 'public')) AS functions,
      (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('app', 'public') AND p.prosecdef) AS definer_functions,
      (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('app', 'public') AND has_function_privilege('anon', p.oid, 'EXECUTE')) AS functions_open_to_anon,
      (SELECT count(*)::int FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_proc p ON p.oid = t.tgfoid JOIN pg_namespace f ON f.oid = p.pronamespace
        WHERE NOT t.tgisinternal AND n.nspname IN ('public', 'auth') AND f.nspname IN ('app', 'public')) AS triggers,
      (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) a JOIN pg_roles r ON r.oid = a.grantee
        WHERE n.nspname = 'public' AND r.rolname IN ('anon', 'authenticated')) AS table_grants,
      (SELECT count(*)::int FROM pg_attribute t JOIN pg_class c ON c.oid = t.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace CROSS JOIN LATERAL aclexplode(t.attacl) a JOIN pg_roles r ON r.oid = a.grantee
        WHERE n.nspname = 'public' AND r.rolname IN ('anon', 'authenticated')) AS column_grants`;
  const noRls = await sql`
    SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND n.nspname = 'public' AND NOT c.relrowsecurity ORDER BY 1`;
  return { tables: Object.fromEntries(rows.map((r) => [r.name, r.rows])), facts: { ...facts }, noRls: noRls.map((r) => r.name) };
}
