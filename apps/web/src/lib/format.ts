/**
 * A calendar day such as 2026-11-04 in the language of the person. It is a day, not a moment, so it is
 * formatted in UTC: the time zone of the device must not move it to the day before or after.
 */
export function formatDay(day: string, locale: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" }).format(date);
}
