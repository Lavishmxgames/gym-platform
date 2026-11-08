import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// public.save_check_in saves the check-in of a day and its discomforts in one transaction, as the caller,
// so row level security and the CHECK constraints apply to every row it touches.

// Days are relative to today and stay a day or two inside the 14 day window, so a run that crosses midnight UTC cannot fail. The edge of the window is tested in check-in-window.test.ts with the clock of the database. The database only accepts today and the 14 days before it (issue 82)
const ymd = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
const id = (n: number) => `00000000-0000-4000-b200-${String(n).padStart(12, "0")}`;
const alice = id(1);
const bob = id(2);
const coach = id(3);

let db: PGlite;

type Save = { day?: string; digestive?: number | null; hours?: number | null; quality?: number | null; effort?: number | null; notes?: string | null; discomforts?: unknown };
const save = (userId: string | null, input: Save = {}, role: "authenticated" | "anon" = "authenticated") =>
  asUser(
    db,
    userId,
    () =>
      db.query<{ id: string }>("SELECT public.save_check_in($1::date, $2::numeric, $3::smallint, $4::smallint, $5::text, $6::jsonb, $7::smallint) AS id", [
        input.day ?? ymd(1),
        input.hours === undefined ? 7 : input.hours,
        input.quality === undefined ? 3 : input.quality,
        input.effort === undefined ? 6 : input.effort,
        input.notes === undefined ? "ok" : input.notes,
        JSON.stringify(input.discomforts ?? []),
        input.digestive === undefined ? null : input.digestive,
      ]),
    role,
  );
const state = async (owner: string, day: string) =>
  (
    await db.query(
      `SELECT c.sleep_hours::float AS hours, c.sleep_quality AS quality, c.session_effort AS effort, c.notes, c.digestive_tolerance AS digestive,
              coalesce((SELECT json_agg(json_build_object('zone', d.zone, 'intensity', d.intensity) ORDER BY d.zone) FROM public.check_in_discomforts d WHERE d.check_in_id = c.id), '[]'::json) AS discomforts
       FROM public.daily_check_ins c WHERE c.user_id = $1 AND c.checked_on = $2`,
      [owner, day],
    )
  ).rows;

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test'), ('${coach}', 'c@x.test');
    UPDATE public.profiles SET role = 'coach' WHERE id = '${coach}';
    INSERT INTO public.coach_clients (coach_id, client_id, status, scopes)
      VALUES ('${coach}', '${alice}', 'accepted', '{training,nutrition,body_metrics,health_samples}');
  `);
});

afterAll(async () => {
  await db.close();
});

describe("save_check_in", () => {
  it("creates the check-in with its discomforts and returns its id", async () => {
    const result = await save(alice, { day: ymd(1), discomforts: [{ zone: "knee", intensity: 3 }, { zone: "neck", intensity: 5 }] });
    expect(result.rows[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await state(alice, ymd(1))).toEqual([
      { hours: 7, quality: 3, effort: 6, notes: "ok", digestive: null, discomforts: [{ zone: "neck", intensity: 5 }, { zone: "knee", intensity: 3 }] },
    ]);
  });

  it("edits the same row on a second save: changes, adds and removes zones in one go", async () => {
    const first = await save(alice, { day: ymd(2), discomforts: [{ zone: "knee", intensity: 3 }, { zone: "hip", intensity: 2 }] });
    const second = await save(alice, { day: ymd(2), hours: 6.5, notes: null, discomforts: [{ zone: "knee", intensity: 6 }, { zone: "wrist", intensity: 1 }] });
    expect(second.rows[0]?.id).toBe(first.rows[0]?.id);
    const [row] = await state(alice, ymd(2));
    expect(row).toMatchObject({ hours: 6.5, notes: null });
    expect(row).toMatchObject({ discomforts: [{ zone: "wrist", intensity: 1 }, { zone: "knee", intensity: 6 }] });
    expect(await db.query("SELECT 1 FROM public.daily_check_ins WHERE user_id = $1 AND checked_on = $2", [alice, ymd(2)])).toHaveProperty("rows.length", 1);
  });

  it("removes every zone when the list is empty", async () => {
    await save(alice, { day: ymd(3), discomforts: [{ zone: "knee", intensity: 3 }] });
    await save(alice, { day: ymd(3), discomforts: [] });
    expect(await state(alice, ymd(3))).toMatchObject([{ discomforts: [] }]);
  });

  it("never errors when the same day is saved again and again", async () => {
    for (let n = 0; n < 5; n++) await save(alice, { day: ymd(4), effort: (n % 10) + 1, discomforts: [{ zone: "foot", intensity: (n % 10) + 1 }] });
    expect(await state(alice, ymd(4))).toMatchObject([{ effort: 5, discomforts: [{ zone: "foot", intensity: 5 }] }]);
    const count = await db.query("SELECT 1 FROM public.check_in_discomforts d JOIN public.daily_check_ins c ON c.id = d.check_in_id WHERE c.user_id = $1 AND c.checked_on = $2", [alice, ymd(4)]);
    expect(count.rows).toHaveLength(1);
  });

  it("leaves the scalars and the zones unchanged when a discomfort fails", async () => {
    await save(alice, { day: ymd(5), hours: 7, discomforts: [{ zone: "knee", intensity: 3 }] });
    const before = await state(alice, ymd(5));
    for (const discomforts of [
      [{ zone: "knee", intensity: 11 }],
      [{ zone: "knee", intensity: 0 }],
      [{ zone: "heart", intensity: 3 }],
      [{ zone: "knee", intensity: 2 }, { zone: "knee", intensity: 4 }],
      [{ zone: "hip" }],
      { zone: "hip", intensity: 2 },
    ]) {
      await expect(save(alice, { day: ymd(5), hours: 3, notes: "changed", discomforts }), JSON.stringify(discomforts)).rejects.toThrow();
      expect(await state(alice, ymd(5)), JSON.stringify(discomforts)).toEqual(before);
    }
  });

  it("leaves everything unchanged when a scalar fails, and creates nothing on a new day", async () => {
    await save(alice, { day: ymd(6), discomforts: [{ zone: "knee", intensity: 3 }] });
    const before = await state(alice, ymd(6));
    for (const bad of [{ hours: 25 }, { quality: 6 }, { effort: 11 }, { digestive: 6 }, { digestive: 0 }, { notes: "a".repeat(501) }]) {
      await expect(save(alice, { day: ymd(6), ...bad, discomforts: [] }), JSON.stringify(bad)).rejects.toThrow();
    }
    expect(await state(alice, ymd(6))).toEqual(before);
    await expect(save(alice, { day: ymd(7), discomforts: [{ zone: "knee", intensity: 99 }] })).rejects.toThrow();
    expect(await state(alice, ymd(7))).toEqual([]);
  });

  it("refuses entries that are not objects or miss the zone or the intensity, with a clear message", async () => {
    await save(alice, { day: ymd(11), discomforts: [{ zone: "knee", intensity: 3 }] });
    const before = await state(alice, ymd(11));
    for (const discomforts of [[1], ["knee"], [null], [[]], [{ intensity: 3 }], [{ zone: "knee" }], [{ zone: "knee", intensity: 3 }, 7]]) {
      await expect(save(alice, { day: ymd(11), hours: 2, discomforts }), JSON.stringify(discomforts)).rejects.toThrow(/object with a zone and an intensity/);
    }
    expect(await state(alice, ymd(11))).toEqual(before);
  });

  it("refuses more than 11 entries and a day before 2020", async () => {
    const twelve = Array.from({ length: 12 }, () => ({ zone: "knee", intensity: 1 }));
    await expect(save(alice, { day: ymd(8), discomforts: twelve })).rejects.toThrow(/at most 11/);
    await expect(save(alice, { day: "2019-12-31" })).rejects.toThrow(/up to 14 days back/);
  });
});

describe("digestive tolerance", () => {
  it("is saved, edited and cleared with the rest of the day", async () => {
    await save(alice, { day: ymd(12), digestive: 4 });
    expect(await state(alice, ymd(12))).toMatchObject([{ digestive: 4 }]);
    await save(alice, { day: ymd(12), digestive: 2 });
    expect(await state(alice, ymd(12))).toMatchObject([{ digestive: 2 }]);
    await save(alice, { day: ymd(12), digestive: null });
    expect(await state(alice, ymd(12))).toMatchObject([{ digestive: null }]);
  });

  it("keeps the other person's value apart on the same day", async () => {
    await save(alice, { day: ymd(12), digestive: 5 });
    await save(bob, { day: ymd(12), digestive: 1 });
    expect(await state(alice, ymd(12))).toMatchObject([{ digestive: 5 }]);
    expect(await state(bob, ymd(12))).toMatchObject([{ digestive: 1 }]);
  });
});

describe("who can call it", () => {
  it("refuses anonymous visitors", async () => {
    await expect(save(null, {}, "anon")).rejects.toThrow(/permission denied/i);
  });

  it("refuses a request with a role but no subject", async () => {
    await expect(save(null)).rejects.toThrow(/not signed in/);
  });

  it("has no argument for the owner, so the owner is always the caller", async () => {
    await save(bob, { day: ymd(9), notes: "bob" });
    expect(await state(alice, ymd(9))).toEqual([]);
    expect(await state(bob, ymd(9))).toMatchObject([{ notes: "bob" }]);
    const args = await db.query<{ args: string }>("SELECT pg_get_function_identity_arguments('public.save_check_in(date, numeric, smallint, smallint, text, jsonb, smallint)'::regprocedure) AS args");
    expect(args.rows[0]?.args).not.toMatch(/user|owner/i);
    await expect(
      asUser(db, bob, () => db.query(`SELECT public.save_check_in('${ymd(9)}', 1, 1, 1, 'x', '[]', 1, '${alice}')`)),
    ).rejects.toThrow(/does not exist/i);
  });

  it("does not let another person change or read the row of someone else, also on the same day", async () => {
    await save(alice, { day: ymd(10), notes: "alice", discomforts: [{ zone: "knee", intensity: 3 }] });
    await save(bob, { day: ymd(10), notes: "bob", discomforts: [{ zone: "hip", intensity: 2 }] });
    expect(await state(alice, ymd(10))).toMatchObject([{ notes: "alice", discomforts: [{ zone: "knee", intensity: 3 }] }]);
    expect(await state(bob, ymd(10))).toMatchObject([{ notes: "bob", discomforts: [{ zone: "hip", intensity: 2 }] }]);
  });

  it("gives a coach with every scope no way into the check-in of a client", async () => {
    await save(coach, { day: ymd(10), notes: "coach" });
    expect(await state(alice, ymd(10))).toMatchObject([{ notes: "alice" }]);
    const seen = await asUser(db, coach, () => db.query("SELECT user_id FROM public.daily_check_ins"));
    expect(seen.rows.every((row) => (row as { user_id: string }).user_id === coach)).toBe(true);
  });

  it("runs as the caller, with an empty search path, and is not callable by public", async () => {
    const info = await db.query<{ prosecdef: boolean; proconfig: string[]; anon: boolean; authenticated: boolean; public_: boolean }>(
      `SELECT prosecdef, proconfig,
              has_function_privilege('anon', oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', oid, 'EXECUTE') AS authenticated,
              has_function_privilege('public', oid, 'EXECUTE') AS public_
       FROM pg_proc WHERE oid = 'public.save_check_in(date, numeric, smallint, smallint, text, jsonb, smallint)'::regprocedure`,
    );
    expect(info.rows[0]).toMatchObject({ prosecdef: false, anon: false, authenticated: true, public_: false });
    expect(info.rows[0]?.proconfig).toContain('search_path=""');
  });
});

describe("the six argument function for the previous app (kept by migration 0025)", () => {
  const callOld = (userId: string | null, day: string, role: "authenticated" | "anon" = "authenticated") =>
    asUser(
      db,
      userId,
      () => db.query<{ id: string }>("SELECT public.save_check_in($1::date, 6::numeric, 2::smallint, 4::smallint, 'old app'::text, '[{\"zone\":\"knee\",\"intensity\":2}]'::jsonb) AS id", [day]),
      role,
    );

  it("still exists, runs as the caller with an empty search path and is closed to anon and public", async () => {
    const info = await db.query<{ prosecdef: boolean; proconfig: string[]; anon: boolean; authenticated: boolean; public_: boolean }>(
      `SELECT prosecdef, proconfig,
              has_function_privilege('anon', oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', oid, 'EXECUTE') AS authenticated,
              has_function_privilege('public', oid, 'EXECUTE') AS public_
       FROM pg_proc WHERE oid = 'public.save_check_in(date, numeric, smallint, smallint, text, jsonb)'::regprocedure`,
    );
    expect(info.rows[0]).toMatchObject({ prosecdef: false, anon: false, authenticated: true, public_: false });
    expect(info.rows[0]?.proconfig).toContain('search_path=""');
    await expect(callOld(null, ymd(1), "anon")).rejects.toThrow(/permission denied/i);
  });

  it("saves for the owner inside the window, edits the same day and leaves digestive_tolerance alone", async () => {
    await save(alice, { day: ymd(13), digestive: 4 });
    const first = await callOld(alice, ymd(8));
    expect(first.rows[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await state(alice, ymd(8))).toMatchObject([{ hours: 6, quality: 2, effort: 4, notes: "old app", digestive: null, discomforts: [{ zone: "knee", intensity: 2 }] }]);
    const again = await callOld(alice, ymd(8));
    expect(again.rows[0]).toEqual(first.rows[0]);
    // An update through the old function sets the other columns and does not touch the new one
    await callOld(alice, ymd(13));
    expect(await state(alice, ymd(13))).toMatchObject([{ notes: "old app", digestive: 4 }]);
  });

  it("is subject to the window policy: 15 days back is refused", async () => {
    await expect(callOld(alice, ymd(15))).rejects.toThrow(/row-level security/i);
  });

  it("does not write for somebody else: the owner is the caller", async () => {
    await callOld(bob, ymd(8));
    expect(await state(bob, ymd(8))).toMatchObject([{ notes: "old app" }]);
  });
});
