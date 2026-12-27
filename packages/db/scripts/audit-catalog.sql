-- Read only audit of the real catalog (issue 151, docs/catalog-audit.md).
-- The PGlite test shim does not reproduce the default privileges of Supabase, so the owner runs this file on gym-QAE and then on gym-dev.
--
-- How to run it: see docs/catalog-audit.md. In short: psql with the Session pooler string, flags -X -q -A -t -v ON_ERROR_STOP=1, option -f this file.
-- Output: one line per check as check_id|status|detail. Status is pass, fail or info. Report only pass or fail per check_id, never the detail.
--
-- What it does and does not do:
-- * One transaction opened with BEGIN READ ONLY, always ended with ROLLBACK. That is the guard. The SET LOCAL below only repeats it
-- * One SELECT over pg_catalog only. It never reads a table of the application, so it can return no row of data
-- * The detail holds object names and counts, at most 10 names per check, never row data. It is always one line, with no pipe and no control character
-- * Read the row a0_scope_floor first: a wrong, empty or unmigrated database would otherwise pass every other check
-- * The shape is guarded by packages/db/src/catalog-audit.test.ts, which runs it on the PGlite shim and on deliberate mutations
--
-- Scope:
-- * "ours" are the schemas public and app
-- * "managed" are the schemas Supabase creates and owns. They are reported as information only (the b and i info rows)
-- * Every other schema that is not a system schema is checked like ours
--
-- The allow lists below repeat the ones of rls-audit.test.ts (tables without policy, definer functions anon may run, the Supabase helper).
-- definer-scope.test.ts is the second source of the two functions anon may run. catalog-audit.test.ts fails when either source drifts.
-- Not judged on purpose: what authenticated may do, because it has grants by design (docs/catalog-audit.md, section Limits).

BEGIN READ ONLY;
SET LOCAL default_transaction_read_only = on;
SET LOCAL statement_timeout = '30s';

WITH
ids(check_id) AS (
  VALUES
    ('a0_scope_floor'),
    ('a_default_privileges'),
    ('b_anon_relations'),
    ('b2_anon_sequences'),
    ('b3_anon_schema_rights'),
    ('c_anon_columns'),
    ('d_rls_enabled'),
    ('e_rls_not_forced'),
    ('f_policy_present'),
    ('g_no_open_policy'),
    ('h_views_invoker'),
    ('i1_definer_search_path'),
    ('i2_definer_anon_execute'),
    ('i3_definer_public_execute'),
    ('j1_owner_not_api_role'),
    ('j2_single_owner'),
    ('k_api_roles_no_bypass')
),
-- The two API roles that the checks look at. A missing role gives NULL here and check k reports it
api AS (
  SELECT (SELECT r.oid FROM pg_catalog.pg_roles r WHERE r.rolname = 'anon') AS anon,
         (SELECT r.oid FROM pg_catalog.pg_roles r WHERE r.rolname = 'authenticated') AS authenticated
),
sch AS (
  SELECT n.oid, n.nspname,
         n.nspname IN ('public', 'app') AS ours,
         n.nspname IN (
           'auth', 'storage', 'realtime', 'extensions', 'graphql', 'graphql_public', 'vault', 'pgbouncer', 'net',
           'supabase_functions', 'supabase_migrations', 'cron', 'pgsodium', 'pgsodium_masks', '_realtime', '_analytics', 'pgtle'
         ) AS managed
  FROM pg_catalog.pg_namespace n
  WHERE n.nspname <> 'information_schema' AND n.nspname NOT LIKE 'pg\_%'
),
-- Tables, partitioned tables, views, materialized views and foreign tables
rel AS (
  SELECT c.oid, s.nspname, c.relname, c.relkind::text AS relkind, c.relowner, c.relrowsecurity, c.relforcerowsecurity, c.reloptions, s.ours, s.managed
  FROM pg_catalog.pg_class c
  JOIN sch s ON s.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
),
-- Security definer functions that are not part of an extension. The signature has no spaces and no schema search, so it is stable
fn AS (
  SELECT p.oid, s.nspname, s.ours, s.managed, p.proowner, p.proconfig, p.proacl,
         s.nspname || '.' || p.proname || '(' || replace(pg_catalog.oidvectortypes(p.proargtypes), ' ', '') || ')' AS sig,
         pg_catalog.quote_ident(s.nspname) || '.' || pg_catalog.quote_ident(p.proname) || '(' || replace(pg_catalog.oidvectortypes(p.proargtypes), ' ', '') || ')' AS qsig
  FROM pg_catalog.pg_proc p
  JOIN sch s ON s.oid = p.pronamespace
  WHERE p.prosecdef
    AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_depend d
      WHERE d.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass AND d.objid = p.oid AND d.deptype = 'e'
    )
),
-- Default privileges of every schema that is not managed by Supabase, and the global ones, that give something to anon, authenticated or PUBLIC
dacl AS (
  SELECT pg_catalog.pg_get_userbyid(d.defaclrole) AS creator, d.defaclrole,
         coalesce(pg_catalog.quote_ident(n.nspname), 'all schemas') AS scope, d.defaclobjtype::text AS kind, coalesce(g.rolname, 'PUBLIC') AS grantee
  FROM pg_catalog.pg_default_acl d
  LEFT JOIN pg_catalog.pg_namespace n ON n.oid = d.defaclnamespace
  CROSS JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) a
  LEFT JOIN pg_catalog.pg_roles g ON g.oid = a.grantee
  WHERE (d.defaclnamespace = 0 OR n.nspname IN (SELECT q.nspname FROM sch q WHERE NOT q.managed))
    AND (a.grantee = 0 OR g.rolname IN ('anon', 'authenticated'))
),
-- The roles that create our tables and our definer functions. Their default privileges decide what a new object gets
makers AS (
  SELECT r.relowner AS role_oid FROM rel r WHERE r.ours AND r.relkind IN ('r', 'p')
  UNION
  SELECT f.proowner FROM fn f WHERE f.ours
),
owners AS (
  SELECT DISTINCT pg_catalog.pg_get_userbyid(m.role_oid) AS owner FROM makers m
),
bad(check_id, obj) AS (
  -- a0: the database has the tables and the definer functions we expect. The floors are the sanity floors of rls-audit.test.ts, not the expected counts
  SELECT 'a0_scope_floor', 'tables of ours: ' || count(*) || ' (floor 30)'
  FROM rel r WHERE r.ours AND r.relkind IN ('r', 'p')
  HAVING count(*) <= 30
  UNION ALL
  SELECT 'a0_scope_floor', 'definer functions of ours: ' || count(*) || ' (floor 20)'
  FROM fn f WHERE f.ours
  HAVING count(*) <= 20
  UNION ALL
  -- a: default privileges of the roles that create our objects
  SELECT 'a_default_privileges', pg_catalog.quote_ident(d.creator) || ' in ' || d.scope || ' kind ' || d.kind || ' to ' || pg_catalog.quote_ident(d.grantee)
  FROM dacl d
  WHERE d.defaclrole IN (SELECT m.role_oid FROM makers m)
  UNION ALL
  -- b: any of the seven table privileges for anon, through PUBLIC, roles and inheritance (has_table_privilege)
  SELECT 'b_anon_relations', pg_catalog.quote_ident(r.nspname) || '.' || pg_catalog.quote_ident(r.relname) || ' (' || r.relkind || ')'
  FROM rel r CROSS JOIN api
  WHERE NOT r.managed
    AND pg_catalog.has_table_privilege(api.anon, r.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  UNION ALL
  -- b2: no sequence privilege for anon
  SELECT 'b2_anon_sequences', pg_catalog.quote_ident(s.nspname) || '.' || pg_catalog.quote_ident(c.relname)
  FROM pg_catalog.pg_class c
  JOIN sch s ON s.oid = c.relnamespace
  CROSS JOIN api
  WHERE c.relkind = 'S' AND NOT s.managed
    AND pg_catalog.has_sequence_privilege(api.anon, c.oid, 'USAGE,SELECT,UPDATE')
  UNION ALL
  -- b3: anon cannot create objects in any schema, and has no access to the schema app
  SELECT 'b3_anon_schema_rights', pg_catalog.quote_ident(s.nspname) || ' ' || p.priv
  FROM sch s
  CROSS JOIN api
  CROSS JOIN (VALUES ('CREATE'), ('USAGE')) p(priv)
  WHERE NOT s.managed
    AND pg_catalog.has_schema_privilege(api.anon, s.oid, p.priv)
    AND (p.priv = 'CREATE' OR s.nspname = 'app')
  UNION ALL
  -- c: column privileges for anon, from a column grant or from a table grant
  SELECT 'c_anon_columns', pg_catalog.quote_ident(r.nspname) || '.' || pg_catalog.quote_ident(r.relname) || '.' || pg_catalog.quote_ident(a.attname) || ':' || p.priv
  FROM rel r
  JOIN pg_catalog.pg_attribute a ON a.attrelid = r.oid
  CROSS JOIN api
  CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES')) p(priv)
  WHERE NOT r.managed AND a.attnum > 0 AND NOT a.attisdropped
    AND pg_catalog.has_column_privilege(api.anon, r.oid, a.attnum, p.priv)
  UNION ALL
  -- d: row level security on for every table of ours
  SELECT 'd_rls_enabled', pg_catalog.quote_ident(r.nspname) || '.' || pg_catalog.quote_ident(r.relname)
  FROM rel r
  WHERE r.ours AND r.relkind IN ('r', 'p') AND NOT r.relrowsecurity
  UNION ALL
  -- e: FORCE row level security off on every table. ADR 0045 is proposed: if the owner decides to force it, this check and the ADR change together
  SELECT 'e_rls_not_forced', pg_catalog.quote_ident(r.nspname) || '.' || pg_catalog.quote_ident(r.relname)
  FROM rel r
  WHERE NOT r.managed AND r.relkind IN ('r', 'p') AND r.relforcerowsecurity
  UNION ALL
  -- f: at least one policy per table. The allow list is the one of rls-audit.test.ts (tablesWithoutPolicies)
  SELECT 'f_policy_present', pg_catalog.quote_ident(r.nspname) || '.' || pg_catalog.quote_ident(r.relname)
  FROM rel r
  WHERE r.ours AND r.relkind IN ('r', 'p')
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid = r.oid)
    AND r.nspname || '.' || r.relname NOT IN ('public.auth_attempts', 'public.auth_throttle', 'public.write_throttle', 'public.known_devices', 'public.device_secrets')
  UNION ALL
  -- g: no permissive policy that matches every row for authenticated, anon or PUBLIC. Same limit as rls-audit.test.ts: only the literal true and 1 = 1.
  -- Known limits, pinned in the test: 2 > 1, auth.uid() IS NOT NULL, true OR x, a function that returns true. rls-matrix.test.ts reads what each policy lets an actor read
  SELECT 'g_no_open_policy', pg_catalog.quote_ident(p.schemaname) || '.' || pg_catalog.quote_ident(p.tablename) || '.' || pg_catalog.quote_ident(p.policyname)
  FROM pg_catalog.pg_policies p
  JOIN sch s ON s.nspname = p.schemaname
  WHERE NOT s.managed AND p.permissive = 'PERMISSIVE'
    AND (p.roles @> '{authenticated}' OR p.roles @> '{anon}' OR p.roles @> '{public}')
    AND (   lower(regexp_replace(coalesce(p.qual, ''), '[()[:space:]]', '', 'g')) IN ('true', '1=1')
         OR lower(regexp_replace(coalesce(p.with_check, ''), '[()[:space:]]', '', 'g')) IN ('true', '1=1'))
  UNION ALL
  -- h: a view or materialized view is security_invoker or has no privilege for anon or authenticated, on the relation or on any column.
  -- A materialized view cannot be security_invoker. PostgreSQL keeps the text as written, so only true, yes, on and 1 count: any other spelling fails on the safe side
  SELECT 'h_views_invoker', pg_catalog.quote_ident(r.nspname) || '.' || pg_catalog.quote_ident(r.relname) || ' (' || r.relkind || ')'
  FROM rel r CROSS JOIN api
  WHERE NOT r.managed AND r.relkind IN ('v', 'm')
    AND NOT (r.relkind = 'v' AND EXISTS (
      SELECT 1 FROM pg_catalog.unnest(coalesce(r.reloptions, '{}')) o WHERE lower(o) ~ '^security_invoker=(true|yes|on|1)$'
    ))
    AND (   pg_catalog.has_table_privilege(api.anon, r.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         OR pg_catalog.has_any_column_privilege(api.anon, r.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
         OR pg_catalog.has_table_privilege(api.authenticated, r.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         OR pg_catalog.has_any_column_privilege(api.authenticated, r.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))
  UNION ALL
  -- i1: empty search_path on every definer function. The helper of Supabase is reported by the i info row, as in rls-audit.test.ts
  SELECT 'i1_definer_search_path', f.qsig
  FROM fn f
  WHERE NOT f.managed
    AND NOT ('search_path=""' = ANY (coalesce(f.proconfig, '{}')))
    AND f.sig <> 'public.rls_auto_enable()'
  UNION ALL
  -- i2: anon runs no definer function, except the two that run before sign in (migration 0049, ADR 0044, definer-scope.test.ts)
  SELECT 'i2_definer_anon_execute', f.qsig
  FROM fn f CROSS JOIN api
  WHERE NOT f.managed
    AND pg_catalog.has_function_privilege(api.anon, f.oid, 'EXECUTE')
    AND f.sig NOT IN ('public.check_auth_throttle(text,text,text)', 'public.record_auth_failure(text,text,text)')
  UNION ALL
  -- i3: PUBLIC runs no definer function. A NULL proacl is the default, which gives PUBLIC the execute right
  SELECT 'i3_definer_public_execute', f.qsig
  FROM fn f
  WHERE NOT f.managed
    AND (f.proacl IS NULL OR EXISTS (
      SELECT 1 FROM pg_catalog.aclexplode(f.proacl) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
    ))
  UNION ALL
  -- j1: no table and no definer function of ours is owned by an API role
  SELECT 'j1_owner_not_api_role', pg_catalog.quote_ident(r.nspname) || '.' || pg_catalog.quote_ident(r.relname) || ' owner ' || pg_catalog.pg_get_userbyid(r.relowner)
  FROM rel r
  WHERE r.ours AND r.relkind IN ('r', 'p') AND pg_catalog.pg_get_userbyid(r.relowner) IN ('anon', 'authenticated', 'service_role')
  UNION ALL
  SELECT 'j1_owner_not_api_role', f.qsig || ' owner ' || pg_catalog.pg_get_userbyid(f.proowner)
  FROM fn f
  WHERE f.ours AND pg_catalog.pg_get_userbyid(f.proowner) IN ('anon', 'authenticated', 'service_role')
  UNION ALL
  -- j2: all of them have one owner
  SELECT 'j2_single_owner', 'owner ' || pg_catalog.quote_ident(o.owner)
  FROM owners o
  WHERE (SELECT count(*) FROM owners) <> 1
  UNION ALL
  -- k: anon and authenticated exist, and they and authenticator (the role of the API server, when it exists) have neither SUPERUSER nor BYPASSRLS
  SELECT 'k_api_roles_no_bypass',
         v.name || CASE WHEN r.rolname IS NULL THEN ' missing' ELSE ' superuser=' || r.rolsuper || ' bypassrls=' || r.rolbypassrls END
  FROM (VALUES ('anon', true), ('authenticated', true), ('authenticator', false)) v(name, required)
  LEFT JOIN pg_catalog.pg_roles r ON r.rolname = v.name
  WHERE (r.rolname IS NULL AND v.required) OR r.rolsuper OR r.rolbypassrls
)
SELECT q.check_id, q.status, regexp_replace(q.detail, '[[:cntrl:]|]', '?', 'g') AS detail
FROM (
SELECT i.check_id,
       CASE WHEN count(b.obj) = 0 THEN 'pass' ELSE 'fail' END AS status,
       CASE WHEN count(b.obj) = 0 THEN 'count=0'
            ELSE 'count=' || count(b.obj) || ' first=' || array_to_string((array_agg(b.obj ORDER BY b.obj))[1:10], ', ') END AS detail
FROM ids i
LEFT JOIN bad b ON b.check_id = i.check_id
GROUP BY i.check_id

UNION ALL
-- a info: default privileges of other roles, for example the ones Supabase keeps for its own admin role. They do not touch our objects
SELECT 'a_info_other_role_defaults', 'info',
       'count=' || count(*) || coalesce(' creators=' || string_agg(DISTINCT pg_catalog.quote_ident(d.creator), ', '), '')
FROM dacl d
WHERE d.defaclrole NOT IN (SELECT m.role_oid FROM makers m)

UNION ALL
-- b info: relations of the schemas managed by Supabase where anon has a privilege, per schema. The schemas are not exposed (see the l rows)
SELECT 'b_info_managed_schemas', 'info',
       coalesce(string_agg(pg_catalog.quote_ident(t.nspname) || '=' || t.n, ', ' ORDER BY t.nspname), 'no managed schema')
FROM (
  SELECT r.nspname, count(*) FILTER (WHERE pg_catalog.has_table_privilege(api.anon, r.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) AS n
  FROM rel r CROSS JOIN api
  WHERE r.managed
  GROUP BY r.nspname
) t

UNION ALL
-- i info: definer functions per schema with their owners
SELECT 'i_info_definer_inventory', 'info',
       coalesce(string_agg(pg_catalog.quote_ident(t.nspname) || '=' || t.n || ' owners ' || t.owners, '; ' ORDER BY t.nspname), 'no definer function')
FROM (
  SELECT f.nspname, count(*) AS n, string_agg(DISTINCT pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(f.proowner)), ', ') AS owners
  FROM fn f
  GROUP BY f.nspname
) t

UNION ALL
-- i info: the real public.rls_auto_enable, as one line. The body is code and not data: only its length, its hash and its first 80 characters
SELECT 'i_info_rls_auto_enable', 'info',
       coalesce(string_agg(
         'owner=' || pg_catalog.pg_get_userbyid(p.proowner)
         || ' definer=' || p.prosecdef
         || ' config=' || coalesce(array_to_string(p.proconfig, ','), 'none')
         || ' language=' || l.lanname
         || ' returns=' || p.prorettype::pg_catalog.regtype::text
         || ' event_triggers=' || (SELECT count(*) FROM pg_catalog.pg_event_trigger e WHERE e.evtfoid = p.oid)
         || ' expected_shape=' || (
              p.prorettype = 'event_trigger'::pg_catalog.regtype
              AND p.prosrc ILIKE '%pg_event_trigger_ddl_commands%'
              AND p.prosrc ILIKE '%enable row level security%')
         || ' body_length=' || length(p.prosrc)
         || ' body_md5=' || md5(p.prosrc)
         || ' body_start=' || regexp_replace(left(p.prosrc, 80), '[[:space:]]+', ' ', 'g'),
         ' ;; '), 'NOT FOUND: the function was dropped or renamed, find out why before relying on the other rows')
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
JOIN pg_catalog.pg_language l ON l.oid = p.prolang
WHERE n.nspname = 'public' AND p.proname = 'rls_auto_enable'

UNION ALL
-- k info: the two roles the API server may use. BYPASSRLS on them is expected on Supabase, it is reported and not judged
SELECT 'k_info_privileged_roles', 'info',
       string_agg(v.name || ': ' || coalesce('superuser=' || r.rolsuper || ' bypassrls=' || r.rolbypassrls, 'absent'), '; ' ORDER BY v.name)
FROM (VALUES ('postgres'), ('service_role')) v(name)
LEFT JOIN pg_catalog.pg_roles r ON r.rolname = v.name

UNION ALL
-- l info: the exposed schemas are a dashboard setting
SELECT 'l_info_exposed_schemas_dashboard', 'info',
       'check by hand in the Supabase dashboard, API settings: expected exposed schemas are public only, app not exposed'

UNION ALL
-- l info: the pgrst.db_schemas setting of a role, when the project keeps it in the catalog
SELECT 'l_info_exposed_schemas_setting', 'info',
       coalesce((
         SELECT string_agg(coalesce(r.rolname, 'all roles') || ': ' || s.cfg, '; ' ORDER BY r.rolname)
         FROM pg_catalog.pg_db_role_setting ds
         LEFT JOIN pg_catalog.pg_roles r ON r.oid = ds.setrole
         CROSS JOIN LATERAL pg_catalog.unnest(ds.setconfig) s(cfg)
         WHERE s.cfg LIKE 'pgrst.db\_schemas=%'
       ), 'not found in the catalog, check the dashboard')

UNION ALL
-- z info: what the run could see, to confirm that it read the database you meant
SELECT 'z_info_scope', 'info',
       'ours_tables=' || (SELECT count(*) FROM rel r WHERE r.ours AND r.relkind IN ('r', 'p'))
       || ' checked_relations=' || (SELECT count(*) FROM rel r WHERE NOT r.managed)
       || ' checked_definer_functions=' || (SELECT count(*) FROM fn f WHERE NOT f.managed)
       || ' managed_schemas=' || (SELECT count(*) FROM sch s WHERE s.managed)

) q
ORDER BY q.check_id;

ROLLBACK;
