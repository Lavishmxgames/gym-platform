import { logWindowDays, shiftDay } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FormMessage, helpClass, inputClass, labelClass } from "@/components/ui/field";
import { Link } from "@/i18n/navigation";
import { formatDayMonth, formatWeekdayShort } from "@/lib/format";

type Props = { day: string; today: string; refused: boolean };

const circle = "inline-flex size-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border-2 border-royal text-royal";
const href = (day: string, today: string) => (day === today ? "/app/nutrition/log" : `/app/nutrition/log?day=${day}`);

/**
 * The day picker of the log (screens 5 and 10b): from 640 px a strip of today and the 14 days before it, on a phone the previous and the next day with
 * the date between them, and always a plain GET form to pick another date (it works without JavaScript, and the address holds only a date, never a
 * nutrition value). Nothing is marked on a day: no dot, no count, no streak, no colour for a day with entries or without (ADR 0029). The current
 * day is `aria-current="page"`. A day older than the window is reachable with the date field and is read only.
 */
export function DayPicker({ day, today, refused }: Props) {
  const t = useTranslations("Nutrition.log");
  const locale = useLocale();
  const days = [...logWindowDays(today)].reverse();
  const previous = shiftDay(day, -1);
  const next = shiftDay(day, 1);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3 sm:hidden">
        <Link href={href(previous, today)} prefetch={false} aria-label={t("previousDay")} className={circle}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d="M10 3.5L5.5 8 10 12.5" />
          </svg>
        </Link>
        <p className="text-base font-semibold text-ink">
          {formatWeekdayShort(day, locale)}, {formatDayMonth(day, locale)}
        </p>
        {day < today ? (
          <Link href={href(next, today)} prefetch={false} aria-label={t("nextDay")} className={circle}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <path d="M6 3.5L10.5 8 6 12.5" />
            </svg>
          </Link>
        ) : (
          <span aria-hidden="true" className="size-11 shrink-0" />
        )}
      </div>

      <nav aria-label={t("daysLabel")} className="hidden sm:block">
        <ol className="grid grid-cols-15 gap-1">
          {days.map((item) => (
            <li key={item} className="flex min-w-0">
              <Link
                href={href(item, today)}
                prefetch={false}
                aria-current={item === day ? "page" : undefined}
                aria-label={`${formatWeekdayShort(item, locale)} ${formatDayMonth(item, locale)}`}
                className={`flex min-h-14 min-w-11 flex-1 flex-col items-center justify-center rounded-2xl border border-gray/25 px-0.5 py-1 text-sm font-semibold no-underline ${item === day ? "bg-navy text-surface hover:text-surface" : "bg-surface text-ink"}`}>
                <span aria-hidden="true">{formatWeekdayShort(item, locale)}</span>
                <span aria-hidden="true" className="text-base">
                  {Number(item.slice(8))}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </nav>

      <details open={refused} className="rounded-3xl border border-gray/25 bg-surface text-ink">
        <summary className="flex min-h-11 cursor-pointer items-center px-5 py-2 text-base font-semibold text-royal">{t("pickDate")}</summary>
        <form method="get" className="flex flex-col gap-4 px-5 pb-5">
          <div className="flex flex-col gap-2">
            <label htmlFor="log-day" className={labelClass}>
              {t("dateLabel")}
            </label>
            <input id="log-day" name="day" type="date" autoComplete="off" required max={today} defaultValue={day} aria-describedby={refused ? "log-day-help log-day-error" : "log-day-help"} className={inputClass} />
            <p id="log-day-help" className={helpClass}>
              {t("dateHelp")}
            </p>
            {refused ? (
              <FormMessage tone="neutral" id="log-day-error" role="alert">
                {t("dayRefused")}
              </FormMessage>
            ) : null}
          </div>
          <Button type="submit" variant="secondary" className="self-start">
            {t("showDay")}
          </Button>
        </form>
      </details>
    </div>
  );
}
