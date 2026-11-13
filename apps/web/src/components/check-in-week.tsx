import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { cellStyles, icons, todayRing } from "@/components/dashboard/week-strip";
import { Section } from "@/components/ui/section";
import { StatusIcon, type IconState } from "@/components/ui/status-chip";
import type { CheckInWeekDay, CheckInWeekState } from "@/lib/check-in-week";
import type { DayStatus } from "@/lib/dashboard-data";

// The cell and the icon of each state come from the strip of the Today tab, so a done day, a day without a check-in and
// today look the same in both places: shape and icon, never colour alone
const cell: Record<CheckInWeekState, DayStatus> = { done: "done", missed: "missed", "today-done": "today", "today-pending": "today" };
const icon: Record<CheckInWeekState, IconState> = { done: icons.done, missed: icons.missed, "today-done": "done", "today-pending": "pending" };
const word: Record<CheckInWeekState, "done" | "missed" | "todayDone" | "todayPending"> = { done: "done", missed: "missed", "today-done": "todayDone", "today-pending": "todayPending" };

/**
 * The last seven days as a strip, with how many of them have a check-in and a line that tells the three states in words. Each day is
 * a link to the form of that day (`?day=`, the same address the day picker builds), so a forgotten day is one tap away. The day
 * shown in the form is `chosen`: it has `aria-current="page"` and the ring, the rest of the states are told as before.
 */
export function CheckInWeek({ days, chosen }: { days: CheckInWeekDay[]; chosen: string }) {
  const t = useTranslations("CheckIn.week");
  const count = days.filter((entry) => entry.state === "done" || entry.state === "today-done").length;
  return (
    <Section id="week" title={t("title")} subtitle={t("subtitle", { done: count })}>
      <div className="flex flex-col gap-3">
        <ol aria-label={t("listLabel")} className="grid grid-cols-4 gap-0.5 min-[360px]:grid-cols-7 sm:gap-1">
          {days.map((entry) => {
            const isChosen = entry.day === chosen;
            return (
              <li key={entry.day} data-state={entry.state} className="flex min-w-0">
                <Link
                  href={`/app/check-in?day=${entry.day}`}
                  // Seven links to the same private page: no prefetch, so the screen does not ask the server for seven renders of health data
                  prefetch={false}
                  aria-current={isChosen ? "page" : undefined}
                  className={`flex min-h-19 min-w-11 flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-0.5 py-1.5 no-underline ${cellStyles[cell[entry.state]]} ${isChosen ? `${todayRing} focus-visible:outline-4` : ""}`}
                >
                  <span aria-hidden="true" className="text-sm font-semibold leading-4">
                    {entry.narrow}
                  </span>
                  <span aria-hidden="true" className="font-display text-xl font-bold leading-[22px]">
                    {entry.number}
                  </span>
                  <StatusIcon state={icon[entry.state]} />
                  <span className="sr-only">
                    {t("dayLabel", { name: entry.name, number: entry.number })}, {t(word[entry.state])}
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
        <p className="text-sm text-gray">{t("legend")}</p>
        <p className="text-sm text-gray">{t("hint")}</p>
      </div>
    </Section>
  );
}
