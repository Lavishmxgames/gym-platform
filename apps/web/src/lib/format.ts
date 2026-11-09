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

/** One letter for a weekday numbered 1 for Monday to 7 for Sunday, such as L M X J V S D in Spanish. Not unique in every language, so it is always read with the full name. */
export function weekdayNarrow(weekday: number, locale: string): string {
  const date = new Date(Date.UTC(2024, 0, ((weekday - 1) % 7) + 1));
  return new Intl.DateTimeFormat(locale, { weekday: "narrow", timeZone: "UTC" }).format(date);
}

/** The time of a moment in the time zone of the person, such as 18:42 */
export function formatTime(moment: string, locale: string, timeZone: string): string {
  const date = new Date(moment);
  if (Number.isNaN(date.getTime())) return moment;
  return new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone }).format(date);
}

/** A calendar day without the year, such as 26 oct or Oct 26, for the week picker and the strip. Formatted in UTC like `formatDay`. */
export function formatDayMonth(day: string, locale: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(date);
}

/** A calendar day in a short form such as Nov 4, 2026, for axes and tables. Formatted in UTC like `formatDay`. */
export function formatShortDay(day: string, locale: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(date);
}

/** The month of a calendar day written out, such as November or noviembre. Formatted in UTC like `formatDay`. */
export function formatMonth(day: string, locale: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }).format(date);
}

/** The month and the year of a calendar day, such as Nov 2026 or nov 2026, for the axis of a chart that spans a year. Formatted in UTC like `formatDay`. */
export function formatMonthYear(day: string, locale: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}
