import { useLocale, useTranslations } from "next-intl";
import { BlockError } from "@/components/ui/block-error";
import { Card } from "@/components/ui/card";
import { Section } from "@/components/ui/section";
import { type IconState } from "@/components/ui/status-chip";
import { TextLink } from "@/components/ui/text-link";
import { formatShortDay } from "@/lib/format";
import type { DayStatus } from "@/lib/dashboard-data";
import type { Loaded, WeekModel } from "./types";

// Shape and icon tell the state, never the colour alone. Done is filled light blue with a check, today is filled navy, a day
// to come is a dashed outline with a clock, a missed day a plain outline with a minus, a day of rest a faint outline with a dash.
// Navy on tint and on surface and surface on navy are in the contrast table of ADR 0014, gray on stone is 6.97 to 1
export const cellStyles: Record<DayStatus, string> = {
  done: "border-2 border-transparent bg-tint text-navy",
  partial: "border-2 border-navy bg-surface text-navy",
  missed: "border border-gray text-gray",
  today: "border-2 border-transparent bg-navy text-surface",
  pending: "border-2 border-dashed border-navy text-navy",
  rest: "border border-gray/25 text-gray",
};

export const icons: Record<DayStatus, IconState> = { done: "done", partial: "partial", missed: "missed", today: "pending", pending: "pending", rest: "rest" };

// Today also gets a royal ring, so it shows even when the day is already done
export const todayRing = "outline-3 outline-offset-2 outline-royal";

/** The seven days of the current week with the state of each one, plus a line that tells them in words */
export function WeekStrip({ model }: { model: Loaded<WeekModel> }) {
  const t = useTranslations("Dashboard");
  if (!model.ok) {
    return (
      <Section id="week" title={t("week.title")}>
        <Card level="secondary">
          <BlockError message={t("error")} retry={t("retry")} href="/app" />
        </Card>
      </Section>
    );
  }
  const week = model.value;
  const planned = week.days.filter((entry) => entry.titles.length > 0);
  const done = planned.filter((entry) => entry.status === "done").length;
  return (
    <Section
      id="week"
      title={t("week.title")}
      subtitle={week.hasProgram ? (planned.length > 0 ? t("week.subtitle", { done, total: planned.length }) : t("week.subtitleNone")) : undefined}
      link={week.hasProgram && week.programId ? { href: `/app/programs/${week.programId}`, label: t("week.link") } : undefined}>
      {week.hasProgram ? <Days days={week.days} done={done} total={planned.length} /> : <NoProgram startsOn={week.startsOn ?? null} />}
    </Section>
  );
}

function NoProgram({ startsOn }: { startsOn: string | null }) {
  const t = useTranslations("Dashboard.week");
  const locale = useLocale();
  return (
    <Card level="secondary">
      <p className="text-base text-gray">{startsOn ? t("startsOn", { day: formatShortDay(startsOn, locale) }) : t("empty")}</p>
      <TextLink href="/app/programs">{t("emptyLink")}</TextLink>
    </Card>
  );
}

// The fill of the bar: one fixed class for each pair of days done and days planned, never a `style` attribute (ADR 0008). Seven days at most
const fillWidth: string[][] = [
  ["w-0"],
  ["w-0", "w-full"],
  ["w-0", "w-1/2", "w-full"],
  ["w-0", "w-1/3", "w-2/3", "w-full"],
  ["w-0", "w-1/4", "w-2/4", "w-3/4", "w-full"],
  ["w-0", "w-1/5", "w-2/5", "w-3/5", "w-4/5", "w-full"],
  ["w-0", "w-1/6", "w-2/6", "w-3/6", "w-4/6", "w-5/6", "w-full"],
  ["w-0", "w-1/7", "w-2/7", "w-3/7", "w-4/7", "w-5/7", "w-6/7", "w-full"],
];

// The seven marks of proposal B: done is a filled royal dot, today a navy ring, the rest hollow. The shape of the outline tells
// the rest apart (dashed is still to come, solid gray is missed, a faint one is rest) and the caption below says it in words
const dotStyles: Record<DayStatus, string> = {
  done: "bg-royal",
  partial: "border-2 border-royal",
  missed: "border-2 border-gray",
  today: "border-[3px] border-navy",
  pending: "border-2 border-dashed border-navy",
  rest: "border border-gray/25",
};

function Days({ days, done, total }: { days: WeekModel["days"]; done: number; total: number }) {
  const t = useTranslations("Dashboard.week");
  const locale = useLocale();
  const list = new Intl.ListFormat(locale, { type: "conjunction", style: "long" });
  const caption = days
    .filter((entry) => entry.titles.length > 0)
    .map((entry) => {
      const titles = list.format(entry.titles);
      if (entry.isToday) return t("captionToday", { titles });
      const state = entry.status === "done" || entry.status === "partial" || entry.status === "missed" ? t(entry.status).toLocaleLowerCase(locale) : null;
      return state ? t("captionDayState", { name: entry.name, titles, state }) : t("captionDay", { name: entry.name, titles });
    });
  // From 768 px the bar, the marks and the sentence sit in a secondary card (ADR 0014 addendum of 2026-12-27), so the right column weighs as much as the rows of Still to do
  return (
    <div className="flex flex-col gap-3 md:rounded-3xl md:border md:border-gray/25 md:bg-surface md:p-6">
      {total > 0 ? (
        <div role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-labelledby="week-subtitle" className="h-2 w-full overflow-hidden rounded-full bg-tint">
          <div data-week-fill className={`week-fill h-full rounded-full bg-royal ${fillWidth[Math.min(7, total)]?.[Math.min(done, total)] ?? "w-0"}`} />
        </div>
      ) : null}
      <ol aria-label={t("listLabel")} className="grid grid-cols-7 gap-1">
        {days.map((entry) => (
          <li key={entry.day} aria-current={entry.isToday ? "date" : undefined} className="flex min-h-11 min-w-0 flex-col items-center justify-center gap-1.5">
            <span aria-hidden="true" className={`text-sm font-semibold leading-4 ${entry.isToday ? "text-navy" : "text-gray"}`}>
              {entry.narrow}
            </span>
            <span aria-hidden="true" className={`size-5 rounded-full ${dotStyles[entry.status]}`} />
            <span className="sr-only">
              {t("dayLabel", { name: entry.name, number: entry.number })}, {t(entry.status)}
              {entry.titles.length > 0 ? `, ${list.format(entry.titles)}` : ""}
            </span>
          </li>
        ))}
      </ol>
      <p className="text-sm text-gray">{caption.length > 0 ? `${caption.join(". ")}.` : t("captionNone")}</p>
    </div>
  );
}
