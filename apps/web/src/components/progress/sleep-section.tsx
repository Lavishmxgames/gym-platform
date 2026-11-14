import { useTranslations } from "next-intl";
import { BlockError } from "@/components/ui/block-error";
import { Card } from "@/components/ui/card";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Section } from "@/components/ui/section";
import { TextLink } from "@/components/ui/text-link";
import { WEIGHT_PERIODS, progressHref, type WeightPeriodKey } from "@/lib/progress-data";
import { LineChart } from "./line-chart";
import type { Loaded, SleepMetricModel, SleepModel } from "./types";

type Choice = { period: WeightPeriodKey; sleep: WeightPeriodKey };

/**
 * Sleep and effort from the check-in, only for the person themselves (the table has no coach scope, ADR 0010). Two small lines over
 * the chosen period, each with its own scale, with the latest value, the range and the table of every value as text. Nothing here
 * judges or scores: no good or bad, no target, no colour of meaning, no arrow, no comparison with other people or days. With
 * fewer than two days of check-ins the view is not drawn, only a line that says what is needed. Progress reads, so no button.
 * The period has its own links (`?sleep=`), so it works without JavaScript and does not move the period of the weight.
 */
export function SleepSection({ model, choice, retryHref }: { model: Loaded<SleepModel>; choice: Choice; retryHref: string }) {
  const t = useTranslations("Progress.sleep");
  const te = useTranslations("Progress");
  return (
    <Section id="sleep" title={t("title")} subtitle={t("subtitle")}>
      <Card level="secondary">{!model.ok ? <BlockError message={te("error")} retry={te("retry")} href={retryHref} /> : <Content sleep={model.value} choice={choice} />}</Card>
    </Section>
  );
}

function Content({ sleep, choice }: { sleep: SleepModel; choice: Choice }) {
  const t = useTranslations("Progress.sleep");
  const period = t(`periodName.${sleep.period}`);
  return (
    <>
      <SegmentedControl
        label={t("periodLabel")}
        compact
        options={WEIGHT_PERIODS.map((option) => ({ href: progressHref({ ...choice, sleep: option.key }, "sleep"), label: t(`periodShort.${option.key}`), current: option.key === sleep.period }))}
      />
      {!sleep.ready ? (
        <div className="flex flex-col gap-1">
          <p className="font-display text-section font-semibold tracking-tight text-ink">{t("emptyTitle")}</p>
          <p className="max-w-prose text-base text-gray">{t("emptyText", { period })}</p>
        </div>
      ) : (
        <>
          <div className="grid gap-6 sm:grid-cols-2">
            {sleep.hours ? <Metric title={t("hours")} metric={sleep.hours} /> : null}
            {sleep.effort ? <Metric title={t("effort")} metric={sleep.effort} /> : null}
          </div>
          {sleep.missing.map((text) => (
            <p key={text} className="text-sm text-gray">
              {text}
            </p>
          ))}
          <details className="text-base">
            <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-royal underline">{t("values")}</summary>
            <table className="mt-1 w-full text-left text-sm">
              <caption className="sr-only">{t("tableCaption", { period })}</caption>
              <thead>
                <tr>
                  <th scope="col" className="py-2 pr-2 sm:pr-3 font-semibold text-gray">
                    {t("columnDate")}
                  </th>
                  <th scope="col" className="py-2 pr-2 sm:pr-3 text-right font-semibold text-gray">
                    {t("columnHours")}
                  </th>
                  <th scope="col" className="py-2 pr-2 sm:pr-3 text-right font-semibold text-gray">
                    {t("columnQuality")}
                  </th>
                  <th scope="col" className="py-2 text-right font-semibold text-gray">
                    {t("columnEffort")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {sleep.rows.map((row) => (
                  <tr key={row.day} className="border-t border-gray/25">
                    <td className="py-2 pr-2 sm:pr-3 text-gray">{row.day}</td>
                    <td className="py-2 pr-2 sm:pr-3 text-right font-semibold tabular-nums text-ink">{row.hours}</td>
                    <td className="py-2 pr-2 sm:pr-3 text-right font-semibold tabular-nums text-ink">{row.quality}</td>
                    <td className="py-2 text-right font-semibold tabular-nums text-ink">{row.effort}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
      <TextLink href="/app/check-in" className="self-start">
        {t("checkInLink")}
      </TextLink>
    </>
  );
}

function Metric({ title, metric }: { title: string; metric: SleepMetricModel }) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h3 className="text-card font-semibold tracking-tight text-ink">{title}</h3>
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-display text-title font-bold tracking-tight tabular-nums text-ink [overflow-wrap:anywhere]">{metric.value}</span>
        <span className="text-sm text-gray">{metric.day}</span>
      </p>
      <LineChart geometry={metric.geometry} box={metric.box} label={metric.chartLabel} className="h-20" />
      <p className="text-sm text-gray">{metric.range}</p>
    </div>
  );
}
