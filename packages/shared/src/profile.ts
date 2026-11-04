import { z } from "zod";
import { weightUnitSchema } from "./weight";

export const locales = ["es", "en"] as const;
export const distanceUnits = ["km", "mi"] as const;

export const localeSchema = z.enum(locales);
export const distanceUnitSchema = z.enum(distanceUnits);

export type Locale = z.infer<typeof localeSchema>;
export type DistanceUnit = z.infer<typeof distanceUnitSchema>;

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** What a person can change about themselves on the settings screen. */
export const profileSettingsSchema = z.object({
  displayName: z
    .string()
    .trim()
    .max(60)
    .transform((value) => (value === "" ? null : value)),
  locale: localeSchema,
  weightUnit: weightUnitSchema,
  distanceUnit: distanceUnitSchema,
  timeZone: z.string().max(64).refine(isValidTimeZone, "unknown time zone"),
});

export type ProfileSettings = z.infer<typeof profileSettingsSchema>;

/**
 * The columns of `profiles` the settings screen writes. The database only lets a person update some
 * columns, and a test in packages/db checks that every column listed here is one of them.
 */
export const PROFILE_SETTINGS_COLUMNS = ["display_name", "locale", "weight_unit", "distance_unit", "timezone"] as const;

export type ProfileSettingsColumn = (typeof PROFILE_SETTINGS_COLUMNS)[number];

export function toProfileUpdate(settings: ProfileSettings): Record<ProfileSettingsColumn, string | null> {
  return {
    display_name: settings.displayName,
    locale: settings.locale,
    weight_unit: settings.weightUnit,
    distance_unit: settings.distanceUnit,
    timezone: settings.timeZone,
  };
}

/** Row of `profiles` as read back for the settings screen, checked so a change in the table is noticed. */
export const profileRowSchema = z.object({
  display_name: z.string().nullable(),
  locale: localeSchema,
  weight_unit: weightUnitSchema,
  distance_unit: distanceUnitSchema,
  timezone: z.string(),
});

export type ProfileRow = z.infer<typeof profileRowSchema>;
