import { z } from "zod";
import { hasUnsafeCharacters } from "./program-import";
import { weightUnitSchema } from "./weight";

export const locales = ["es", "en"] as const;
export const distanceUnits = ["km", "mi"] as const;

export const localeSchema = z.enum(locales);
export const distanceUnitSchema = z.enum(distanceUnits);

export type Locale = z.infer<typeof localeSchema>;
export type DistanceUnit = z.infer<typeof distanceUnitSchema>;

/**
 * A name of the IANA database, the same rule as the database (migration 0035, app.canonical_time_zone). Intl also accepts
 * offsets such as +01:00, which PostgreSQL does not list as zone names, so they are refused here to keep both sides equal.
 */
export function isValidTimeZone(timeZone: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(timeZone)) return false;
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
    .refine((value) => !hasUnsafeCharacters(value), "unsafe_text")
    .transform((value) => (value === "" ? null : value)),
  locale: localeSchema,
  weightUnit: weightUnitSchema,
  distanceUnit: distanceUnitSchema,
  timeZone: z.string().max(64).refine(isValidTimeZone, "unknown time zone"),
  /** The person chose not to see their weight on the dashboard or be reminded of it. A display preference only */
  hideWeight: z.boolean(),
});

export type ProfileSettings = z.infer<typeof profileSettingsSchema>;

/**
 * The columns of `profiles` the settings screen writes. The database only lets a person update some
 * columns, and a test in packages/db checks that every column listed here is one of them.
 */
export const PROFILE_SETTINGS_COLUMNS = ["display_name", "locale", "weight_unit", "distance_unit", "timezone", "hide_weight"] as const;

export type ProfileSettingsColumn = (typeof PROFILE_SETTINGS_COLUMNS)[number];

export function toProfileUpdate(settings: ProfileSettings): Record<ProfileSettingsColumn, string | boolean | null> {
  return {
    display_name: settings.displayName,
    locale: settings.locale,
    weight_unit: settings.weightUnit,
    distance_unit: settings.distanceUnit,
    timezone: settings.timeZone,
    hide_weight: settings.hideWeight,
  };
}

/** Row of `profiles` as read back for the settings screen, checked so a change in the table is noticed. */
export const profileRowSchema = z.object({
  display_name: z.string().nullable(),
  locale: localeSchema,
  weight_unit: weightUnitSchema,
  distance_unit: distanceUnitSchema,
  timezone: z.string(),
  /** Missing on a row read before migration 0028 is applied: the weight shows, as it always did */
  hide_weight: z.boolean().default(false),
});

export type ProfileRow = z.infer<typeof profileRowSchema>;
