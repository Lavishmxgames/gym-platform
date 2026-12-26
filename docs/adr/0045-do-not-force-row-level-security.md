# ADR 0045: Do not force row level security on the tables

Español: [0045-do-not-force-row-level-security.es.md](0045-do-not-force-row-level-security.es.md)

* Status: proposed, waits for the owner's decision
* Date: 2026-12-26
* Issue: 63. Related: ADR 0011 (no service key), ADR 0042 (erasure log), ADR 0044 (attempt limits)

## Context

* Every table has row level security enabled. None has `FORCE ROW LEVEL SECURITY`, so the table owner is not subject to the policies
* `docs/security.md` said one table was "not forced like the other tables". That was inaccurate: no table is forced
* The policies name `authenticated` and `anon`. Those roles own nothing
* The owner role runs the migrations and the `SECURITY DEFINER` functions. Some of them touch tables closed to every API role: `auth_attempts`, `auth_throttle` and `erasure_tombstones`
* `service_role` has `BYPASSRLS`, so `FORCE` would not constrain it. The app uses no service key (ADR 0011)
* The PGlite tests run as a superuser, so forcing would give no test benefit

## Options

* A. Do not force. Rely on no API role owning a table and none having `SUPERUSER` or `BYPASSRLS`. Simple, and the definer functions keep working. The cost is that the owner is outside the policies
* B. Force every table. The owner would also obey the policies, but every definer function that writes a closed table would need a policy for the owner, and `service_role` stays outside anyway
* C. Force only the health data tables. A smaller change than B, but it adds a second class of table and the same owner policies

## Decision

* Option A, proposed. Do not force row level security
* The protection that counts: the API roles own nothing and the migrations create or change no role and never grant `SUPERUSER` or `BYPASSRLS` (`backdoors.test.ts`), and every table has row level security on (`rls-audit.test.ts`). Which role the app connects as is a setting of the Supabase project, not something a test can show, and the read only audit of the real catalog (issue 151) covers it
* `rls-audit.test.ts` pins `relforcerowsecurity = false` on every table, with a comment that it is deliberate. A change of this decision changes that test and this ADR together

## Consequences

* Easier: migrations and definer functions need no policy for the owner
* Harder: nothing in the database stops the owner role from reading a table, so the owner credentials stay out of the app
* Reverse this decision if the app connects as the table owner or as a role with `BYPASSRLS`, or if a path that is not a definer function runs as the owner
