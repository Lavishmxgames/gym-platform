import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// Limits on coach requests, issue 33: nobody can be flooded with requests and a person can see who is asking.

const uid = (n: number) => `00000000-0000-4000-8300-${String(n).padStart(12, "0")}`;
const alice = uid(1);
const bob = uid(2);
const coaches = Array.from({ length: 7 }, (_, i) => uid(100 + i));
const busyCoach = uid(200);
const clients = Array.from({ length: 52 }, (_, i) => uid(1000 + i));

const tooMany = /too many pending/i;
const checkCode = (error: unknown) => (error as { code?: string }).code;

let db: PGlite;

const ask = (coach: string, client: string) =>
  asUser(db, coach, () => db.exec(`INSERT INTO public.coach_clients (coach_id, client_id) VALUES ('${coach}', '${client}')`));

beforeAll(async () => {
  db = await createTestDb();
  const people = [alice, bob, ...coaches, busyCoach, ...clients];
  await db.exec(
    `INSERT INTO auth.users (id, email) VALUES ${people.map((id, i) => `('${id}', 'u${i}@x.test')`).join(", ")}`,
  );
  await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id IN (${[...coaches, busyCoach].map((id) => `'${id}'`).join(", ")})`);
  await db.exec(`UPDATE public.profiles SET display_name = 'Coach ' || id WHERE role = 'coach'`);
});

afterAll(async () => {
  await db.close();
});

describe("pending coach requests", () => {
  it("allow five pending requests for one person and refuse the sixth, from any coach", async () => {
    for (const coach of coaches.slice(0, 5)) await ask(coach, alice);
    // The sixth coach cannot see the other requests through row level security, the limit still applies
    await expect(ask(coaches[5]!, alice)).rejects.toThrow(tooMany);
  });

  it("do not count requests that were answered", async () => {
    // The person turns one down, so a new coach can ask again
    await asUser(db, alice, () =>
      db.exec(`UPDATE public.coach_clients SET status = 'revoked' WHERE client_id = '${alice}' AND coach_id = '${coaches[0]}'`),
    );
    await expect(ask(coaches[5]!, alice)).resolves.toBeDefined();
    await expect(ask(coaches[6]!, alice)).rejects.toThrow(tooMany);
  });

  it("limit one coach to fifty pending requests", async () => {
    for (const client of clients.slice(0, 50)) await ask(busyCoach, client);
    await expect(ask(busyCoach, clients[50]!)).rejects.toThrow(/from this coach/i);
  });

  it("still let a coach ask another person", async () => {
    await expect(ask(coaches[6]!, bob)).resolves.toBeDefined();
  });
});

describe("who is asking", () => {
  it("shows a person only the pending requests sent to them, with the coach name", async () => {
    const rows = await asUser(db, bob, () =>
      db.query<{ coach_id: string; coach_name: string }>("SELECT coach_id, coach_name FROM public.pending_coach_requests()"),
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]?.coach_id).toBe(coaches[6]);
    expect(rows.rows[0]?.coach_name).toBe(`Coach ${coaches[6]}`);
  });

  it("shows nothing to someone nobody asked", async () => {
    const rows = await asUser(db, clients[51]!, () => db.query("SELECT * FROM public.pending_coach_requests()"));
    expect(rows.rows).toHaveLength(0);
  });

  it("does not show a coach the requests of other people", async () => {
    const rows = await asUser(db, coaches[6]!, () => db.query("SELECT * FROM public.pending_coach_requests()"));
    expect(rows.rows).toHaveLength(0);
  });

  it("is not callable without signing in", async () => {
    await expect(asUser(db, null, () => db.query("SELECT * FROM public.pending_coach_requests()"), "anon")).rejects.toThrow(
      /permission denied/i,
    );
  });

  it("keeps the limit function out of reach of every role", async () => {
    for (const role of ["anon", "authenticated"]) {
      const result = await db.query<{ ok: boolean }>(
        `SELECT has_function_privilege('${role}', 'app.limit_pending_coach_requests()', 'EXECUTE') AS ok`,
      );
      expect(result.rows[0]?.ok).toBe(false);
    }
  });
  it("hides a coach who is no longer a coach and shows the short identifier", async () => {
    const row = await asUser(db, bob, () =>
      db.query<{ coach_short_id: string }>("SELECT coach_short_id FROM public.pending_coach_requests()"),
    );
    expect(row.rows[0]?.coach_short_id).toBe(coaches[6]!.slice(0, 8));
    await db.exec(`UPDATE public.profiles SET role = 'user' WHERE id = '${coaches[6]}'`);
    const after = await asUser(db, bob, () => db.query("SELECT * FROM public.pending_coach_requests()"));
    expect(after.rows).toHaveLength(0);
  });
});

describe("a decision of the person stays", () => {
  const carol = uid(3);
  const coachX = uid(300);
  const coachY = uid(301);

  beforeAll(async () => {
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${carol}', 'c@x.test'), ('${coachX}', 'x@x.test'), ('${coachY}', 'y@x.test')`);
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id IN ('${coachX}', '${coachY}')`);
  });

  it("does not let a coach erase a revoked link to ask again", async () => {
    await ask(coachX, carol);
    await asUser(db, carol, () => db.exec(`UPDATE public.coach_clients SET status = 'revoked' WHERE client_id = '${carol}'`));
    const deleted = await asUser(db, coachX, () =>
      db.query(`DELETE FROM public.coach_clients WHERE coach_id = '${coachX}' AND client_id = '${carol}' RETURNING id`),
    );
    expect(deleted.rows).toHaveLength(0);
    await expect(ask(coachX, carol)).rejects.toThrow(/unique|duplicate/i);
  });

  it("lets the person erase the link, then the coach can ask again", async () => {
    await asUser(db, carol, () => db.exec(`DELETE FROM public.coach_clients WHERE client_id = '${carol}' AND coach_id = '${coachX}'`));
    await expect(ask(coachX, carol)).resolves.toBeDefined();
  });

  it("lets a coach withdraw a pending request and end an accepted link", async () => {
    const withdrawn = await asUser(db, coachX, () =>
      db.query(`DELETE FROM public.coach_clients WHERE coach_id = '${coachX}' AND client_id = '${carol}' RETURNING id`),
    );
    expect(withdrawn.rows).toHaveLength(1);
    await db.exec(`INSERT INTO public.coach_clients (coach_id, client_id, status) VALUES ('${coachY}', '${carol}', 'accepted')`);
    const ended = await asUser(db, coachY, () =>
      db.query(`DELETE FROM public.coach_clients WHERE coach_id = '${coachY}' AND client_id = '${carol}' RETURNING id`),
    );
    expect(ended.rows).toHaveLength(1);
  });

  it("applies the cap when old links are moved back to pending", async () => {
    const dave = uid(4);
    const many = Array.from({ length: 6 }, (_, i) => uid(400 + i));
    await db.exec(
      `INSERT INTO auth.users (id, email) VALUES ('${dave}', 'd@x.test'), ${many.map((id, i) => `('${id}', 'm${i}@x.test')`).join(", ")}`,
    );
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id IN (${many.map((id) => `'${id}'`).join(", ")})`);
    await db.exec(
      `INSERT INTO public.coach_clients (coach_id, client_id, status) VALUES ${many.map((id) => `('${id}', '${dave}', 'revoked')`).join(", ")}`,
    );
    const back = (coach: string) =>
      asUser(db, dave, () => db.exec(`UPDATE public.coach_clients SET status = 'pending' WHERE client_id = '${dave}' AND coach_id = '${coach}'`));
    for (const coach of many.slice(0, 5)) await back(coach);
    await expect(back(many[5]!)).rejects.toThrow(tooMany);
  });

  it("reports the cap as a check violation, not as a service failure", async () => {
    const erin = uid(5);
    const group = Array.from({ length: 6 }, (_, i) => uid(500 + i));
    await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${erin}', 'e@x.test'), ${group.map((id, i) => `('${id}', 'g${i}@x.test')`).join(", ")}`);
    await db.exec(`UPDATE public.profiles SET role = 'coach' WHERE id IN (${group.map((id) => `'${id}'`).join(", ")})`);
    for (const coach of group.slice(0, 5)) await ask(coach, erin);
    const error = await ask(group[5]!, erin).catch((e: unknown) => e);
    expect(checkCode(error)).toBe("23514");
  });

  it("limits the scopes a person can write", async () => {
    await ask(coachY, carol);
    await expect(
      asUser(db, carol, () =>
        db.exec(
          `UPDATE public.coach_clients SET scopes = ARRAY(SELECT 'training'::public.coach_scope FROM generate_series(1, 11)) WHERE client_id = '${carol}'`,
        ),
      ),
    ).rejects.toThrow(/check constraint/i);
  });
});
