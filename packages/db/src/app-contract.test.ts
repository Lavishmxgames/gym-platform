import { PROFILE_SETTINGS_COLUMNS, profileSettingsSchema, toProfileUpdate } from "@gym/shared";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb } from "./testing/pglite";

// Ties the application to the policies: what the app writes must be what the database allows.

const alice = "00000000-0000-4000-c000-000000000001";
const bob = "00000000-0000-4000-c000-000000000002";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`INSERT INTO auth.users (id, email) VALUES ('${alice}', 'a@x.test'), ('${bob}', 'b@x.test')`);
});

afterAll(async () => {
  await db.close();
});

describe("profile settings", () => {
  const settings = profileSettingsSchema.parse({
    displayName: "Alice",
    locale: "en",
    weightUnit: "lb",
    distanceUnit: "mi",
    timeZone: "America/New_York",
    hideWeight: true,
  });

  it("lets a person write every column the settings screen writes, in one statement", async () => {
    const update = toProfileUpdate(settings);
    const assignments = PROFILE_SETTINGS_COLUMNS.map((column, index) => `${column} = $${index + 1}`).join(", ");
    const values = PROFILE_SETTINGS_COLUMNS.map((column) => update[column]);

    const result = await asUser(db, alice, () =>
      db.query(`UPDATE public.profiles SET ${assignments} WHERE id = '${alice}' RETURNING id`, values),
    );
    expect(result.rows).toHaveLength(1);

    const stored = await db.query<{ display_name: string; locale: string; weight_unit: string; distance_unit: string; timezone: string; hide_weight: boolean }>(
      `SELECT display_name, locale, weight_unit, distance_unit, timezone, hide_weight FROM public.profiles WHERE id = '${alice}'`,
    );
    expect(stored.rows[0]).toEqual({
      display_name: "Alice",
      locale: "en",
      weight_unit: "lb",
      distance_unit: "mi",
      timezone: "America/New_York",
      hide_weight: true,
    });
  });

  it("lets a person read the same columns back", async () => {
    const result = await asUser(db, alice, () =>
      db.query(`SELECT ${PROFILE_SETTINGS_COLUMNS.join(", ")} FROM public.profiles WHERE id = '${alice}'`),
    );
    expect(result.rows).toHaveLength(1);
  });

  it("does not let a person change the role, the identity or the creation date", async () => {
    for (const assignment of ["role = 'admin'", `id = '${bob}'`, "created_at = now()"]) {
      await expect(
        asUser(db, alice, () => db.exec(`UPDATE public.profiles SET ${assignment} WHERE id = '${alice}'`)),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it("does not let a person change the profile of someone else", async () => {
    const result = await asUser(db, alice, () =>
      db.query(`UPDATE public.profiles SET display_name = 'Hacked' WHERE id = '${bob}' RETURNING id`),
    );
    expect(result.rows).toHaveLength(0);
  });
});
