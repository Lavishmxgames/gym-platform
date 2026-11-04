import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";

// Mirrors two lints of the Supabase Performance Advisor so they fail in CI instead of in the dashboard.

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.close();
});

describe("performance lints", () => {
  it("has at most one permissive policy per table and action for the API roles", async () => {
    const result = await db.query<{ tablename: string; action: string; policies: number }>(`
      SELECT tablename, action, count(*)::int AS policies
      FROM (
        SELECT tablename,
               unnest(CASE WHEN cmd = 'ALL' THEN ARRAY['SELECT','INSERT','UPDATE','DELETE'] ELSE ARRAY[cmd] END) AS action
        FROM pg_policies
        WHERE schemaname = 'public'
          AND permissive = 'PERMISSIVE'
          AND (roles @> ARRAY['authenticated']::name[] OR roles @> ARRAY['public']::name[])
      ) expanded
      GROUP BY tablename, action
      HAVING count(*) > 1
      ORDER BY tablename, action
    `);
    expect(result.rows).toEqual([]);
  });

  it("has an index that starts with the columns of every foreign key", async () => {
    const result = await db.query<{ table_name: string; constraint_name: string }>(`
      SELECT c.conrelid::regclass::text AS table_name, c.conname AS constraint_name
      FROM pg_constraint c
      WHERE c.contype = 'f'
        AND c.connamespace = 'public'::regnamespace
        AND NOT EXISTS (
          SELECT 1 FROM pg_index i
          WHERE i.indrelid = c.conrelid
            AND i.indpred IS NULL
            AND i.indexprs IS NULL
            AND (string_to_array(i.indkey::text, ' ')::int2[])[1:cardinality(c.conkey)] = c.conkey
        )
      ORDER BY 1, 2
    `);
    expect(result.rows).toEqual([]);
  });

  it("keeps row level security on every table", async () => {
    const result = await db.query<{ relname: string }>(`
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity
    `);
    expect(result.rows).toEqual([]);
  });
});
