import { z } from "zod";
import { isCalendarDay } from "./strength";

/** Zones where a person can report discomfort. The same list is an enum in the database. */
export const discomfortZones = [
  "neck",
  "shoulder",
  "elbow",
  "wrist",
  "upper_back",
  "lower_back",
  "hip",
  "knee",
  "ankle",
  "foot",
  "other",
] as const;
export const discomfortZoneSchema = z.enum(discomfortZones);
export type DiscomfortZone = z.infer<typeof discomfortZoneSchema>;

export const CHECK_IN_NOTES_MAX = 500;
/** From this intensity the screen asks the person to stop and consult a professional. It is a notice, not advice. */
export const STRONG_DISCOMFORT_INTENSITY = 7;

/** Line breaks and tabs are fine in a note, other control characters, including U+0000, are not. */
function hasNoControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127) return false;
  }
  return true;
}

const intensitySchema = z.number().int().min(1).max(10);

const nullableInt = (min: number, max: number) => z.number().int().min(min).max(max).nullable();

/** Sleep in hours with one decimal, 7.5 is fine and 7.55 is not. */
const sleepHoursSchema = z
  .number()
  .min(0)
  .max(24)
  .refine((value) => Math.abs(value * 10 - Math.round(value * 10)) < 1e-9, "sleep_step")
  .nullable();

export const discomfortInputSchema = z.object({ zone: discomfortZoneSchema, intensity: intensitySchema });
export type DiscomfortInput = z.infer<typeof discomfortInputSchema>;

/**
 * What a person reports about a day: sleep, how hard the session felt and where it hurts. All of it is
 * subjective and optional, but an empty check-in is not saved. The owner is never part of the input.
 */
export const checkInInputSchema = z
  .object({
    checkedOn: z.string().refine(isCalendarDay, "not a calendar day"),
    sleepHours: sleepHoursSchema,
    sleepQuality: nullableInt(1, 5),
    sessionEffort: nullableInt(1, 10),
    notes: z.string().trim().max(CHECK_IN_NOTES_MAX).refine(hasNoControlCharacters, "control_chars").nullable(),
    discomforts: z
      .array(discomfortInputSchema)
      .max(discomfortZones.length)
      .refine((list) => new Set(list.map((item) => item.zone)).size === list.length, "duplicate_zone"),
  })
  .refine(
    (value) =>
      value.sleepHours !== null ||
      value.sleepQuality !== null ||
      value.sessionEffort !== null ||
      (value.notes !== null && value.notes !== "") ||
      value.discomforts.length > 0,
    "empty",
  );

export type CheckInInput = z.infer<typeof checkInInputSchema>;

/** The columns of `daily_check_ins` the app writes. Never the owner, the day of an existing row never changes. */
export type CheckInRecord = {
  sleep_hours: number | null;
  sleep_quality: number | null;
  session_effort: number | null;
  notes: string | null;
};

export function buildCheckInRecord(input: CheckInInput): CheckInRecord {
  return {
    sleep_hours: input.sleepHours,
    sleep_quality: input.sleepQuality,
    session_effort: input.sessionEffort,
    notes: input.notes === null || input.notes === "" ? null : input.notes,
  };
}

/** Row of `daily_check_ins` with its discomforts as the database returns them. Numbers may arrive as text. */
export const checkInRowSchema = z.object({
  id: z.uuid(),
  checked_on: z.string().refine(isCalendarDay),
  sleep_hours: z.coerce.number().nullable(),
  sleep_quality: z.number().int().nullable(),
  session_effort: z.number().int().nullable(),
  notes: z.string().nullable(),
  check_in_discomforts: z.array(z.object({ zone: discomfortZoneSchema, intensity: z.number().int() })),
});
export type CheckInRow = z.infer<typeof checkInRowSchema>;

export function hasStrongDiscomfort(discomforts: readonly { intensity: number }[]): boolean {
  return discomforts.some((item) => item.intensity >= STRONG_DISCOMFORT_INTENSITY);
}

/** Zones in the order of the list, so the screen and the tests do not depend on the order the database returns. */
export function sortDiscomforts<T extends { zone: DiscomfortZone }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => discomfortZones.indexOf(a.zone) - discomfortZones.indexOf(b.zone));
}

export type CheckInField = "sleepHours" | "sleepQuality" | "sessionEffort" | "notes" | "discomforts" | "form";
export type CheckInFieldError = "sleep_step" | "range" | "too_long" | "control_chars" | "duplicate_zone" | "empty" | "invalid";

/** Turns the issues of a failed parse into one short code per field, so the screen can say what is wrong where. */
export function checkInFieldErrors(issues: readonly { code: string; message: string; path: readonly PropertyKey[] }[]): Partial<Record<CheckInField, CheckInFieldError>> {
  const fields: readonly string[] = ["sleepHours", "sleepQuality", "sessionEffort", "notes", "discomforts"];
  const known: readonly string[] = ["sleep_step", "control_chars", "duplicate_zone", "empty"];
  const result: Partial<Record<CheckInField, CheckInFieldError>> = {};
  for (const issue of issues) {
    const head = String(issue.path[0] ?? "");
    const field: CheckInField = fields.includes(head) ? (head as CheckInField) : "form";
    if (result[field]) continue;
    if (known.includes(issue.message)) result[field] = issue.message as CheckInFieldError;
    else if (issue.code === "too_big" && field === "notes") result[field] = "too_long";
    else if (issue.code === "too_big" || issue.code === "too_small") result[field] = "range";
    else result[field] = "invalid";
  }
  return result;
}
