import { buildCheckInRecord, checkInInputSchema } from "@gym/shared";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// What the app writes for a check-in must be what the database accepts for the owner, and nothing else.

// Days relative to today: the database only accepts today and the 14 days before it (issue 82)
const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
const alice = "00000000-0000-4000-b100-000000000001";
let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test')`);
});

afterAll(async () => {
  await db.close();
});

describe("check-in contract", () => {
  it("stores the record the app builds, with one decimal of sleep and its discomforts", async () => {
    const input = checkInInputSchema.parse({
      checkedOn: day(2),
      sleepHours: 7.5,
      sleepQuality: 4,
      sessionEffort: 8,
      digestiveTolerance: 4,
      notes: "  tired legs ",
      discomforts: [{ zone: "lower_back", intensity: 4 }],
    });
    const record = buildCheckInRecord(input);
    const created = await asUser(db, alice, () =>
      db.query<{ id: string }>(
        "INSERT INTO public.daily_check_ins (user_id, checked_on, sleep_hours, sleep_quality, session_effort, digestive_tolerance, notes) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id",
        [alice, input.checkedOn, record.sleep_hours, record.sleep_quality, record.session_effort, record.digestive_tolerance, record.notes],
      ),
    );
    const checkInId = created.rows[0]?.id ?? "";
    await asUser(db, alice, () =>
      db.query("INSERT INTO public.check_in_discomforts (check_in_id, zone, intensity) VALUES ($1, $2, $3)", [checkInId, "lower_back", 4]),
    );
    const read = await asUser(db, alice, () =>
      db.query(
        "SELECT sleep_hours::float AS sleep_hours, sleep_quality, session_effort, digestive_tolerance, notes, (SELECT count(*)::int FROM public.check_in_discomforts d WHERE d.check_in_id = c.id) AS discomforts FROM public.daily_check_ins c WHERE c.id = $1",
        [checkInId],
      ),
    );
    expect(read.rows[0]).toEqual({ sleep_hours: 7.5, sleep_quality: 4, session_effort: 8, digestive_tolerance: 4, notes: "tired legs", discomforts: 1 });
  });

  it("accepts every value the schema accepts at its edges", async () => {
    const edges = [
      { day: day(12), sleepHours: 0, sleepQuality: 1, sessionEffort: 1, digestiveTolerance: 1 },
      { day: day(0), sleepHours: 24, sleepQuality: 5, sessionEffort: 10, digestiveTolerance: 5 },
    ];
    for (const edge of edges) {
      const input = checkInInputSchema.parse({ checkedOn: edge.day, ...edge, notes: "x".repeat(500), discomforts: [{ zone: "other", intensity: 10 }] });
      const record = buildCheckInRecord(input);
      await asUser(db, alice, () =>
        db.query("INSERT INTO public.daily_check_ins (user_id, checked_on, sleep_hours, sleep_quality, session_effort, digestive_tolerance, notes) VALUES ($1, $2, $3, $4, $5, $6, $7)", [
          alice,
          input.checkedOn,
          record.sleep_hours,
          record.sleep_quality,
          record.session_effort,
          record.digestive_tolerance,
          record.notes,
        ]),
      );
    }
  });
});
