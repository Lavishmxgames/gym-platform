import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, migrationFiles } from "./testing/pglite";

// Migration 0035, issue 124 (ADR 0025): the time zone of a profile is checked in the database, and the window of the check-in uses
// the functions app.canonical_time_zone, app.profile_today and app.in_check_in_window. The six argument save_check_in
// (issue 123) is covered in checkin-cleanup.test.ts.

const TAG = "0035_checkin_cleanup_and_time_zones";
const index = migrationFiles().findIndex((file) => file.endsWith(`${TAG}.sql`));
const uid = (n: number) => `00000000-0000-4000-e351-${String(n).padStart(12, "0")}`;
const alice = uid(1);
const bob = uid(2);
const carol = uid(3); // a legacy profile with the zone in lower case
const dana = uid(4); // a legacy profile with a zone PostgreSQL does not know
const erin = uid(5); // changes the zone through the settings
const SEVEN = "public.save_check_in(date, numeric, smallint, smallint, text, jsonb, smallint)";

let db: PGlite;

const q = <T extends object>(who: string | null, sql: string, params: unknown[] = [], role: "authenticated" | "anon" = "authenticated") =>
  asUser(db, who, () => db.query<T>(sql, params), role);
const scalar = async <T>(sql: string, params: unknown[] = []) => (await db.query<{ v: T }>(sql, params)).rows[0]!.v;
const canonical = (zone: string | null) => scalar<string | null>("SELECT app.canonical_time_zone($1) AS v", [zone]);
const localToday = (zone: string) => scalar<string>("SELECT (timezone($1, now()))::date::text AS v", [zone]);
const shift = (day: string, days: number) => scalar<string>("SELECT ($1::date + $2::int)::text AS v", [day, days]);
const setZone = (who: string, zone: string) => q(who, "UPDATE public.profiles SET timezone = $1 WHERE id = $2 RETURNING timezone", [zone, who]);
const checkIn = (who: string, day: string) =>
  q<{ id: string }>(who, "SELECT public.save_check_in($1::date, 7::numeric, 3::smallint, 5::smallint, NULL, '[]'::jsonb, 3::smallint) AS id", [day]);
const zoneOf = (who: string) => scalar<string>("SELECT timezone AS v FROM public.profiles WHERE id = $1", [who]);
const withoutTrigger = async (sql: string) => {
  await db.exec(`ALTER TABLE public.profiles DISABLE TRIGGER profiles_normalize_time_zone; ${sql}; ALTER TABLE public.profiles ENABLE TRIGGER profiles_normalize_time_zone;`);
};

beforeAll(async () => {
  expect(index, "the migration must stay in the journal").toBe(35);
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${carol}', 'c@x.test'), ('${dana}', 'd@x.test'), ('${erin}', 'e@x.test')`);
  // Legacy rows as they could exist before the migration: the trigger is off while they are written
  await withoutTrigger(`UPDATE public.profiles SET timezone = 'pacific/kiritimati' WHERE id = '${carol}'; UPDATE public.profiles SET timezone = 'Mars/Olympus_Mons' WHERE id = '${dana}'`);
});

afterAll(async () => {
  await db.close();
});

describe("app.canonical_time_zone", () => {
  it("gives the canonical name for any capitalization", async () => {
    expect(await canonical("UTC")).toBe("UTC");
    expect(await canonical("utc")).toBe("UTC");
    expect(await canonical("europe/madrid")).toBe("Europe/Madrid");
    expect(await canonical("EUROPE/MADRID")).toBe("Europe/Madrid");
    expect(await canonical("america/new_york")).toBe("America/New_York");
    expect(await canonical("America/Argentina/Buenos_Aires")).toBe("America/Argentina/Buenos_Aires");
    expect(await canonical("Etc/GMT+12")).toBe("Etc/GMT+12");
  });

  it("returns NULL for everything that is not a name of the database", async () => {
    for (const zone of ["Mars/Olympus_Mons", "", " UTC", "UTC ", "Europe/Madrid\n", "+01:00", "-05", "PST", "UTC+3", "posix/Europe/Madrid", "right/UTC", "Europe/%", "Europe/Madri_", null]) {
      expect(await canonical(zone), JSON.stringify(zone)).toBeNull();
    }
  });

  it("is STABLE, runs as the caller with an empty search path and is closed to anon and PUBLIC", async () => {
    const rows = await db.query<{ fn: string; provolatile: string; prosecdef: boolean; proconfig: string[]; anon: boolean; auth: boolean; pub: boolean }>(
      `SELECT p.oid::regprocedure::text AS fn, p.provolatile, p.prosecdef, p.proconfig,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
              EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS pub
       FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('canonical_time_zone', 'profile_today', 'in_check_in_window') ORDER BY 1`,
    );
    expect(rows.rows.map((r) => r.fn)).toEqual(["app.canonical_time_zone(text)", "app.in_check_in_window(uuid,date)", "app.profile_today(uuid)"]);
    for (const r of rows.rows) {
      expect(r, r.fn).toMatchObject({ provolatile: "s", prosecdef: false, anon: false, auth: true, pub: false });
      expect(r.proconfig).toContain('search_path=""');
    }
    await expect(q(null, "SELECT app.canonical_time_zone('UTC')", [], "anon")).rejects.toThrow(/permission denied/i);
    await expect(q(null, "SELECT app.profile_today($1)", [alice], "anon")).rejects.toThrow(/permission denied/i);
    await expect(q(null, "SELECT app.in_check_in_window($1, CURRENT_DATE)", [alice], "anon")).rejects.toThrow(/permission denied/i);
  });

  it("gives the right local date across the clock change of America/New_York and Europe/Madrid", async () => {
    // Spring forward in New York was 2026-03-08 07:00Z (UTC-5 to UTC-4); fall back 2026-11-01 06:00Z (UTC-4 to UTC-5)
    // Madrid: 2026-03-29 01:00Z (UTC+1 to UTC+2) and 2026-10-25 01:00Z (UTC+2 to UTC+1)
    const at = (zone: string, instant: string) => scalar<string>("SELECT (timezone(app.canonical_time_zone($1), $2::timestamptz))::date::text AS v", [zone, instant]);
    expect(await at("america/new_york", "2026-03-09T03:59:59Z")).toBe("2026-03-08"); // 23:59:59 EDT
    expect(await at("america/new_york", "2026-03-09T04:00:00Z")).toBe("2026-03-09"); // 00:00 EDT
    expect(await at("america/new_york", "2026-03-08T04:59:59Z")).toBe("2026-03-07"); // 23:59:59 EST, the day before the change
    expect(await at("america/new_york", "2026-11-02T04:59:59Z")).toBe("2026-11-01"); // 23:59:59 EST after the fall back
    expect(await at("america/new_york", "2026-11-02T05:00:00Z")).toBe("2026-11-02");
    expect(await at("europe/madrid", "2026-03-28T22:59:59Z")).toBe("2026-03-28"); // 23:59:59 CET
    expect(await at("europe/madrid", "2026-03-28T23:00:00Z")).toBe("2026-03-29"); // 00:00 CET
    expect(await at("europe/madrid", "2026-03-29T21:59:59Z")).toBe("2026-03-29"); // 23:59:59 CEST
    expect(await at("europe/madrid", "2026-03-29T22:00:00Z")).toBe("2026-03-30");
    expect(await at("europe/madrid", "2026-10-24T21:59:59Z")).toBe("2026-10-24");
    expect(await at("europe/madrid", "2026-10-24T22:00:00Z")).toBe("2026-10-25");
    // The 14 days are calendar days (a date minus an integer), so the span is the same on both sides of a clock change
    expect(await shift("2026-03-30", -14)).toBe("2026-03-16");
    expect(await shift("2026-11-05", -14)).toBe("2026-10-22");
  });
});

describe("the trigger on profiles.timezone", () => {
  it("is enabled, closed to everybody and fires on insert and on an update of the zone only", async () => {
    const trigger = await db.query<{ tgenabled: string; def: string }>("SELECT tgenabled, pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE tgname = 'profiles_normalize_time_zone'");
    expect(trigger.rows[0]?.tgenabled).toBe("O");
    expect(trigger.rows[0]?.def).toMatch(/BEFORE INSERT OR UPDATE OF timezone ON public\.profiles/);
    const fn = await db.query<{ anon: boolean; auth: boolean; pub: boolean; prosecdef: boolean; proconfig: string[] }>(
      `SELECT has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
              EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS pub, p.prosecdef, p.proconfig
       FROM pg_proc p WHERE p.oid = 'app.normalize_profile_time_zone()'::regprocedure`,
    );
    expect(fn.rows[0]).toMatchObject({ anon: false, auth: false, pub: false, prosecdef: false });
    expect(fn.rows[0]?.proconfig).toContain('search_path=""');
  });

  it("stores the canonical capitalization when the person saves a zone", async () => {
    expect((await setZone(erin, "europe/madrid")).rows).toEqual([{ timezone: "Europe/Madrid" }]);
    expect((await setZone(erin, "AMERICA/NEW_YORK")).rows).toEqual([{ timezone: "America/New_York" }]);
    expect((await setZone(erin, "utc")).rows).toEqual([{ timezone: "UTC" }]);
    expect(await zoneOf(erin)).toBe("UTC");
  });

  it("refuses a zone that is not a name of the database, with 23514 and the prefix invalid_time_zone", async () => {
    for (const zone of ["Mars/Olympus_Mons", "", " Europe/Madrid", "+01:00", "PST", "posix/UTC", "Europe/Madrid; DROP TABLE public.profiles"]) {
      await expect(setZone(erin, zone), JSON.stringify(zone)).rejects.toMatchObject({ code: "23514", message: expect.stringMatching(/^invalid_time_zone:/) });
    }
    expect(await zoneOf(erin)).toBe("UTC");
  });

  it("checks a new row too, and a new account starts with UTC", async () => {
    const fresh = uid(9);
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${fresh}', 'f@x.test')`);
    expect(await zoneOf(fresh)).toBe("UTC");
    await expect(db.query("UPDATE public.profiles SET timezone = 'Nowhere/Land' WHERE id = $1", [fresh])).rejects.toThrow(/invalid_time_zone/);
  });

  it("does not check an update that leaves the zone alone, so a person with a bad zone can still save their other settings", async () => {
    const changed = await q<{ display_name: string; timezone: string }>(dana, "UPDATE public.profiles SET display_name = 'Dana', locale = 'en' WHERE id = $1 RETURNING display_name, timezone", [dana]);
    expect(changed.rows).toEqual([{ display_name: "Dana", timezone: "Mars/Olympus_Mons" }]);
    // Sending the same bad zone back (the settings form sends every field) is not a change either
    expect((await setZone(dana, "Mars/Olympus_Mons")).rows).toEqual([{ timezone: "Mars/Olympus_Mons" }]);
    // A different bad zone is refused, and a good one fixes the profile
    await expect(setZone(dana, "Mars/Phobos")).rejects.toThrow(/invalid_time_zone/);
    expect(await zoneOf(dana)).toBe("Mars/Olympus_Mons");
  });

  it("does not let a person write the zone of somebody else, and a visitor cannot write at all", async () => {
    const other = await q<{ id: string }>(bob, "UPDATE public.profiles SET timezone = 'Europe/Madrid' WHERE id = $1 RETURNING id", [erin]);
    expect(other.rows).toEqual([]);
    expect(await zoneOf(erin)).toBe("UTC");
    await expect(q(null, "UPDATE public.profiles SET timezone = 'Europe/Madrid' WHERE id = $1", [erin], "anon")).rejects.toThrow(/permission denied/i);
  });
});

describe("the window of the check-in with the new functions", () => {
  it("reads the window from the function, not from pg_timezone_names, in the policy and in save_check_in", async () => {
    const policy = await scalar<string>("SELECT with_check AS v FROM pg_policies WHERE tablename = 'daily_check_ins' AND policyname = 'daily_check_ins_insert'");
    expect(policy).toMatch(/app\.in_check_in_window\(user_id, checked_on\)/);
    expect(policy).not.toMatch(/pg_timezone_names/);
    // The policy cannot be silently widened: one permissive INSERT policy for authenticated only, and no other INSERT policy on the table
    const attrs = await db.query<{ policyname: string; permissive: string; roles: string; cmd: string }>(
      "SELECT policyname, permissive, roles::text AS roles, cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'daily_check_ins' AND cmd IN ('INSERT', 'ALL') ORDER BY 1",
    );
    expect(attrs.rows).toEqual([{ policyname: "daily_check_ins_insert", permissive: "PERMISSIVE", roles: "{authenticated}", cmd: "INSERT" }]);
    const body = await scalar<string>("SELECT prosrc AS v FROM pg_proc WHERE oid = $1::regprocedure", [SEVEN]);
    expect(body).toMatch(/app\.profile_today\(v_user\)/);
    expect(body).not.toMatch(/pg_timezone_names/);
  });

  it("uses the real zone of a profile stored in lower case, as timezone() does (the case the policy used to get wrong)", async () => {
    // carol is stored as pacific/kiritimati (UTC+14)
    const today = await localToday("Pacific/Kiritimati");
    expect(await scalar<string>("SELECT app.profile_today($1)::text AS v", [carol])).toBe(today);
    await checkIn(carol, today);
    await checkIn(carol, await shift(today, -14));
    await expect(checkIn(carol, await shift(today, -15))).rejects.toThrow(/day_out_of_window/);
    await expect(checkIn(carol, await shift(today, 1))).rejects.toThrow(/day_out_of_window/);
    const direct = (day: string) => q(carol, "INSERT INTO public.daily_check_ins (user_id, checked_on) VALUES ($1, $2)", [carol, day]);
    await direct(await shift(today, -13));
    await expect(direct(await shift(today, 1))).rejects.toThrow(/row-level security/i);
    await expect(direct(await shift(today, -15))).rejects.toThrow(/row-level security/i);
  });

  it("falls back to UTC for a person who still has a zone PostgreSQL does not know, in the policy and in the function", async () => {
    const today = await localToday("UTC");
    expect(await scalar<string>("SELECT app.profile_today($1)::text AS v", [dana])).toBe(today);
    await checkIn(dana, today);
    await checkIn(dana, await shift(today, -14));
    await expect(checkIn(dana, await shift(today, -15))).rejects.toThrow(/day_out_of_window/);
    await expect(checkIn(dana, await shift(today, 1))).rejects.toThrow(/day_out_of_window/);
    await expect(q(dana, "INSERT INTO public.daily_check_ins (user_id, checked_on) VALUES ($1, $2)", [dana, await shift(today, 1)])).rejects.toThrow(/row-level security/i);
  });

  it("uses the zone saved through the settings, with the 14 day rule kept (America/New_York and Europe/Madrid)", async () => {
    for (const [zone, saved] of [["america/new_york", "America/New_York"], ["europe/madrid", "Europe/Madrid"]] as const) {
      expect((await setZone(erin, zone)).rows).toEqual([{ timezone: saved }]);
      const today = await localToday(saved);
      expect(await scalar<string>("SELECT app.profile_today($1)::text AS v", [erin])).toBe(today);
      for (const [day, ok] of [[today, true], [await shift(today, -14), true], [await shift(today, -15), false], [await shift(today, 1), false]] as const) {
        expect(await scalar<boolean>("SELECT app.in_check_in_window($1, $2::date) AS v", [erin, day]), `${saved} ${day}`).toBe(ok);
        if (ok) await checkIn(erin, day);
        else await expect(checkIn(erin, day)).rejects.toMatchObject({ code: "23514", message: expect.stringMatching(/^day_out_of_window:/) });
      }
    }
  });

  it("keeps an old day readable and removable, and a NULL day is outside the window", async () => {
    const old = await shift(await localToday("UTC"), -40);
    await db.query("INSERT INTO public.daily_check_ins (user_id, checked_on, notes) VALUES ($1, $2, 'old')", [bob, old]);
    expect((await q(bob, "SELECT notes FROM public.daily_check_ins WHERE checked_on = $1", [old])).rows).toEqual([{ notes: "old" }]);
    await expect(checkIn(bob, old)).rejects.toThrow(/day_out_of_window/);
    expect((await q(bob, "DELETE FROM public.daily_check_ins WHERE checked_on = $1 RETURNING id", [old])).rows).toHaveLength(1);
    expect(await scalar<boolean | null>("SELECT app.in_check_in_window($1, NULL) AS v", [bob])).toBeNull();
    await expect(q(bob, "INSERT INTO public.daily_check_ins (user_id, checked_on) VALUES ($1, NULL)", [bob])).rejects.toThrow(/null value|row-level security/i);
  });

  it("gives a stranger only the UTC date, never the zone of somebody else, and keeps check-ins owner only", async () => {
    // Bob asks for the day of carol: row level security hides her profile, so the answer is the UTC date
    const seen = await q<{ v: string }>(bob, "SELECT app.profile_today($1)::text AS v", [carol]);
    expect(seen.rows[0]?.v).toBe(await localToday("UTC"));
    expect((await q(bob, "SELECT id FROM public.daily_check_ins WHERE user_id = $1", [carol])).rows).toEqual([]);
    await expect(q(bob, "INSERT INTO public.daily_check_ins (user_id, checked_on) VALUES ($1, $2)", [carol, await localToday("UTC")])).rejects.toThrow(/row-level security/i);
  });
});

describe("the data fix of the migration on a database that had profiles with other capitalizations", () => {
  it("rewrites only the capitalization, leaves an unknown zone and the other rows alone, and loses nothing", async () => {
    const pre = await createTestDb({ migrations: index });
    await pre.exec(`
      INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${carol}', 'c@x.test'), ('${dana}', 'd@x.test'), ('${erin}', 'e@x.test');
      UPDATE public.profiles SET timezone = 'europe/madrid', display_name = 'Carol' WHERE id = '${carol}';
      UPDATE public.profiles SET timezone = 'Mars/Olympus_Mons' WHERE id = '${dana}';
      UPDATE public.profiles SET timezone = 'America/New_York' WHERE id = '${erin}';
      UPDATE public.profiles SET timezone = 'AMERICA/BOGOTA' WHERE id = '${bob}';
    `);
    const was = await pre.query<Record<string, unknown>>("SELECT id, display_name, locale, timezone FROM public.profiles ORDER BY id");
    await pre.exec(readFileSync(migrationFiles()[index]!, "utf8"));
    const now = await pre.query<Record<string, unknown> & { id: string; timezone: string }>("SELECT id, display_name, locale, timezone FROM public.profiles ORDER BY id");
    expect(Object.fromEntries(now.rows.map((r) => [r.id, r.timezone]))).toEqual({
      [alice]: "UTC",
      [bob]: "America/Bogota",
      [carol]: "Europe/Madrid",
      [dana]: "Mars/Olympus_Mons",
      [erin]: "America/New_York",
    });
    // Everything but the zones is as it was
    const strip = (rows: Record<string, unknown>[]) => rows.map((row) => ({ ...row, timezone: null }));
    expect(strip(now.rows)).toEqual(strip(was.rows));
    await pre.close();
  });
});
