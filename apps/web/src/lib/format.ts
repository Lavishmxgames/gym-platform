/**
 * A calendar day such as 2026-11-04 in the language of the person. It is a day, not a moment, so it is
 * formatted in UTC: the time zone of the device must not move it to the day before or after.
 */
export function formatDay(day: string, locale: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" }).format(date);
}

/** Name of a weekday numbered 1 for Monday to 7 for Sunday, in the language of the person. */
export function weekdayName(weekday: number, locale: string): string {
  // 1 January 2024 was a Monday
  const date = new Date(Date.UTC(2024, 0, ((weekday - 1) % 7) + 1));
  return new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(date);
}

/** A calendar day in a short form such as Nov 4, 2026, for axes and tables. Formatted in UTC like `formatDay`. */
export function formatShortDay(day: string, locale: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(date);
}
