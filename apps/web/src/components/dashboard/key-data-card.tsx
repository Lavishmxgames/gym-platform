import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { StatusPill } from "./status-pill";
import { WeightSparkline } from "./weight-sparkline";
import type { KeyDataModel } from "./types";

const tile = "min-w-0 rounded-3xl border border-gray/25 bg-surface p-6 text-ink";
const label = "text-sm font-semibold text-gray";
const value = "font-display text-3xl font-bold leading-tight tracking-tight [overflow-wrap:anywhere]";
const context = "text-base text-gray";
const link = "inline-flex min-h-11 items-center self-start text-base";

/**
 * Three facts at the top of the dashboard: the latest weight, the last finished workout and the check-ins of the last
 * seven days. Each is a label, a value and a date or a line of context, all as text. The weight is only a value and its
 * date: no change since the last one, no arrow, no colour of good or bad, no goal (ADR 0014, "Dashboard key data").
 * The page reads and words the data, this component only draws it.
 */
export function KeyDataCard({ model }: { model: KeyDataModel }) {
  const t = useTranslations("Dashboard.keyData");
  const { weight, workout, checkIns, hideWeight } = model;
  return (
    <section aria-labelledby="keydata-title" className="flex flex-col gap-4">
      <h2 id="keydata-title" className="text-xl font-bold tracking-tight">
        {t("title")}
      </h2>
      <ul className={`grid gap-4 ${hideWeight ? "md:grid-cols-2" : "md:grid-cols-3"}`}>
        {hideWeight ? null : (
        <li className={tile}>
          <dl className="flex flex-col gap-2">
            <dt className={label}>{t("weight.label")}</dt>
            {weight ? (
              <>
                <dd className={value}>{weight.value}</dd>
                <dd className={context}>{weight.ago === null ? t("weight.dateOnly", { day: weight.day }) : t("weight.date", { day: weight.day, days: weight.ago })}</dd>
                {weight.trend ? (
                  <dd>
                    <WeightSparkline trend={weight.trend} />
                  </dd>
                ) : null}
                <dd>
                  <Link href="/app/check-in" className={link}>
                    {t("weight.update")}
                  </Link>
                </dd>
              </>
            ) : (
              <>
                <dd className={value}>{t("weight.emptyTitle")}</dd>
                <dd className={context}>{t("weight.emptyText")}</dd>
                <dd>
                  <Link href="/app/check-in" className={link}>
                    {t("weight.add")}
                  </Link>
                </dd>
              </>
            )}
          </dl>
        </li>
        )}

        <li className={tile}>
          <dl className="flex flex-col gap-2">
            <dt className={label}>{t("workout.label")}</dt>
            {workout.last ? (
              <>
                <dd className={`${value} text-2xl`}>{workout.last.title ?? t("workout.untitled")}</dd>
                <dd className={context}>{workout.last.ago === null ? t("workout.dateOnly", { day: workout.last.day }) : t("workout.date", { day: workout.last.day, days: workout.last.ago })}</dd>
                <dd>
                  <Link href={`/app/log/${workout.last.id}`} className={link}>
                    {t("workout.open")}
                  </Link>
                </dd>
              </>
            ) : (
              <>
                <dd className={`${value} text-2xl`}>{t("workout.emptyTitle")}</dd>
                <dd className={context}>{t("workout.emptyText")}</dd>
                <dd>
                  <Link href="/app/programs" className={link}>
                    {t("workout.emptyLink")}
                  </Link>
                </dd>
              </>
            )}
            {workout.openId ? (
              <dd className="flex flex-wrap items-center gap-x-3">
                <StatusPill state="pending" tone="light">
                  {t("workout.inProgress")}
                </StatusPill>
                <Link href={`/app/log/${workout.openId}`} className={link}>
                  {t("workout.continue")}
                </Link>
              </dd>
            ) : null}
          </dl>
        </li>

        <li className={tile}>
          <dl className="flex flex-col gap-2">
            <dt className={label}>{t("checkIns.label")}</dt>
            <dd className={value}>{t("checkIns.value", { count: checkIns.count, total: checkIns.total })}</dd>
            <dd className={context}>{checkIns.count === 0 ? t("checkIns.none") : t("checkIns.context")}</dd>
            <dd>
              <Link href="/app/check-in" className={link}>
                {checkIns.count === 0 ? t("checkIns.start") : t("checkIns.open")}
              </Link>
            </dd>
          </dl>
        </li>
      </ul>
    </section>
  );
}
