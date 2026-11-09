import { describe, expect, it } from "vitest";
import {
  PROFILE_SETTINGS_COLUMNS,
  isValidTimeZone,
  profileRowSchema,
  profileSettingsSchema,
  toProfileUpdate,
} from "./profile";

const valid = { displayName: "Alice", locale: "es", weightUnit: "kg", distanceUnit: "km", timeZone: "Europe/Madrid", hideWeight: false };

describe("profileSettingsSchema", () => {
  it("accepts valid settings", () => {
    expect(profileSettingsSchema.parse(valid)).toEqual(valid);
  });

  it("trims the name and turns an empty name into null", () => {
    expect(profileSettingsSchema.parse({ ...valid, displayName: "  Alice  " }).displayName).toBe("Alice");
    expect(profileSettingsSchema.parse({ ...valid, displayName: "   " }).displayName).toBeNull();
  });

  it("rejects names that are too long", () => {
    expect(profileSettingsSchema.safeParse({ ...valid, displayName: "x".repeat(61) }).success).toBe(false);
    expect(profileSettingsSchema.safeParse({ ...valid, displayName: "x".repeat(60) }).success).toBe(true);
  });

  it("rejects unknown languages, units and time zones", () => {
    expect(profileSettingsSchema.safeParse({ ...valid, locale: "fr" }).success).toBe(false);
    expect(profileSettingsSchema.safeParse({ ...valid, weightUnit: "st" }).success).toBe(false);
    expect(profileSettingsSchema.safeParse({ ...valid, distanceUnit: "nmi" }).success).toBe(false);
    expect(profileSettingsSchema.safeParse({ ...valid, timeZone: "Mars/Olympus" }).success).toBe(false);
    expect(profileSettingsSchema.safeParse({ ...valid, timeZone: "" }).success).toBe(false);
  });

  it("rejects values that are not text", () => {
    expect(profileSettingsSchema.safeParse({ ...valid, displayName: null }).success).toBe(false);
    expect(profileSettingsSchema.safeParse({}).success).toBe(false);
  });

  it("takes the choice to hide the weight as a boolean only", () => {
    expect(profileSettingsSchema.parse({ ...valid, hideWeight: true }).hideWeight).toBe(true);
    for (const bad of ["on", "true", 1, null, undefined]) expect(profileSettingsSchema.safeParse({ ...valid, hideWeight: bad }).success, String(bad)).toBe(false);
  });
});

describe("time zones", () => {
  it("recognizes real zones", () => {
    for (const zone of ["UTC", "Europe/Madrid", "America/Mexico_City", "America/New_York"]) {
      expect(isValidTimeZone(zone), zone).toBe(true);
    }
  });
});

describe("toProfileUpdate", () => {
  it("maps the settings to the columns of the table and nothing else", () => {
    const update = toProfileUpdate(profileSettingsSchema.parse(valid));
    expect(Object.keys(update).sort()).toEqual([...PROFILE_SETTINGS_COLUMNS].sort());
    expect(update).toEqual({
      display_name: "Alice",
      locale: "es",
      weight_unit: "kg",
      distance_unit: "km",
      timezone: "Europe/Madrid",
      hide_weight: false,
    });
  });

  it("carries the choice to hide the weight", () => {
    expect(toProfileUpdate(profileSettingsSchema.parse({ ...valid, hideWeight: true })).hide_weight).toBe(true);
  });

  it("never includes the role or the identity", () => {
    const update = toProfileUpdate(profileSettingsSchema.parse(valid));
    expect(update).not.toHaveProperty("role");
    expect(update).not.toHaveProperty("id");
  });
});

describe("profileRowSchema", () => {
  it("accepts a row as the table returns it", () => {
    const row = { display_name: null, locale: "en", weight_unit: "lb", distance_unit: "mi", timezone: "UTC", hide_weight: true };
    expect(profileRowSchema.parse(row)).toEqual(row);
  });

  it("shows the weight when the row has no setting yet, as before migration 0028", () => {
    const row = { display_name: null, locale: "en", weight_unit: "lb", distance_unit: "mi", timezone: "UTC" };
    expect(profileRowSchema.parse(row).hide_weight).toBe(false);
    expect(profileRowSchema.safeParse({ ...row, hide_weight: "yes" }).success).toBe(false);
  });

  it("rejects a row that changed shape", () => {
    expect(profileRowSchema.safeParse({ display_name: null, locale: "en" }).success).toBe(false);
    expect(profileRowSchema.safeParse({ display_name: null, locale: "xx", weight_unit: "kg", distance_unit: "km", timezone: "UTC" }).success).toBe(false);
  });
});
