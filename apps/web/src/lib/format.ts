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

/** A calendar day with its weekday in full, such as lunes 23 nov or Monday Nov 23. Formatted in UTC like `formatDay`. */
export function formatWeekdayDayMonth(day: string, locale: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(date).replace(/,/g, "");
}

/** A calendar day with the month in full and no year, such as 2 de noviembre or November 2. Formatted in UTC like `formatDay`. */
export function formatDayMonthLong(day: string, locale: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "UTC" }).format(date);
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

/** The short weekday of a calendar day, such as lun or Mon. Formatted in UTC like `formatDay`. */
export function formatWeekdayShort(day: string, locale: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(date).replace(/\.$/, "");
}

/** The month of a `YYYY-MM` with its year, such as noviembre de 2026 or November 2026. Formatted in UTC like `formatDay`. */
export function formatMonthKey(month: string, locale: string): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return month;
  return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}

/** Only the name of the month of a `YYYY-MM`, such as noviembre or November. Formatted in UTC like `formatDay`. */
export function formatMonthKeyName(month: string, locale: string): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return month;
  return new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }).format(date);
}

/** A calendar day with a short weekday and month, such as mié 4 nov or Wed Nov 4. Formatted in UTC like `formatDay`. */
export function formatDayShortWithWeekday(day: string, locale: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(date).replace(/[.,]/g, "");
}

/** Upper cases the first letter in the language of the person, for a month or a day that opens a heading */
export function capitalize(text: string, locale: string): string {
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

/** The month and the year of a calendar day, such as Nov 2026 or nov 2026, for the axis of a chart that spans a year. Formatted in UTC like `formatDay`. */
export function formatMonthYear(day: string, locale: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}
