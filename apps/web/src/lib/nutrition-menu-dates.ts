import { formatShortDay } from "@/lib/format";

type Say = (key: "range" | "from" | "until", values: Record<string, string>) => string;

/** The dates of a menu in words: from, until, or both. Nothing is counted or compared (no "days left"). Null when the menu has no date */
export function menuDatesText(say: Say, locale: string, menu: { startsOn: string | null; endsOn: string | null }): string | null {
  if (menu.startsOn && menu.endsOn) return say("range", { start: formatShortDay(menu.startsOn, locale), end: formatShortDay(menu.endsOn, locale) });
  if (menu.startsOn) return say("from", { date: formatShortDay(menu.startsOn, locale) });
  if (menu.endsOn) return say("until", { date: formatShortDay(menu.endsOn, locale) });
  return null;
}
