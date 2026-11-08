import { useLocale, useTranslations } from "next-intl";
import { formatShortDay } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { StatusPill } from "./status-pill";
import type { WeekModel } from "./types";

/** The seven days of the current week with the session of each one and whether it is done. Icon plus word for a state. */
export function WeekCard({ model }: { model: WeekModel }) {
  const t = useTranslations("Dashboard.week");
  const locale = useLocale();
  return (
    <section aria-labelledby="week-title" className="flex flex-col gap-4 rounded-3xl border border-gray/25 bg-surface p-6 text-ink">
      <h2 id="week-title" className="text-xl font-bold tracking-tight">
        {t("title")}
      </h2>
      {model.hasProgram ? (
        <ol className="flex flex-col gap-2 text-base">
          {model.days.map((entry) => (
            <li key={entry.day} aria-current={entry.isToday ? "date" : undefined} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className="flex flex-col">
                <span className={entry.isToday ? "font-semibold" : ""}>
                  {entry.name}
                  {entry.isToday ? ` · ${t("today")}` : ""}
                </span>
                {entry.titles.length > 0 ? <span className="text-sm text-gray">{entry.titles.join(", ")}</span> : null}
              </span>
              {entry.status === "rest" ? (
                <span className="text-sm text-gray">{t("rest")}</span>
              ) : (
                <StatusPill state={entry.status === "today" ? "pending" : entry.status} tone="light">
                  {t(entry.status)}
                </StatusPill>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <>
          <p className="text-base text-gray">{model.startsOn ? t("startsOn", { day: formatShortDay(model.startsOn, locale) }) : t("empty")}</p>
          <Button href="/app/programs" variant="secondary" className="self-start">
            {t("emptyLink")}
          </Button>
        </>
      )}
    </section>
  );
}
