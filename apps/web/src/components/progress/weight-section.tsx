import { useTranslations } from "next-intl";
import { BlockError } from "@/components/ui/block-error";
import { Card } from "@/components/ui/card";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Section } from "@/components/ui/section";
import { TextLink } from "@/components/ui/text-link";
import { WEIGHT_PERIODS, progressHref } from "@/lib/progress-data";
import { LineChart } from "./line-chart";
import type { Loaded, WeightModel } from "./types";

/**
 * The weight in Progress: the latest value with its date, the period links, the large neutral chart and the same values as a
 * table. Weight rules (ADR 0014, 0017): value and date, one royal line, no arrow, no change since the last one, no goal, no
 * percentage, no colour of good or bad. The tint fill and the numbers of the axis are an exception for this chart only (ADR 0014,
 * "Progress dashboard"). The page does not render this section for a person who hides their weight, and does not read it.
 * Secondary card: Progress reads, it has no filled button.
 */
export function WeightSection({ model, retryHref }: { model: Loaded<WeightModel | null>; retryHref: string }) {
  const t = useTranslations("Progress");
  return (
    <Section id="weight" title={t("weight.title")} subtitle={t("weight.subtitle")}>
      <Card level="secondary">{model.ok ? <Content weight={model.value} /> : <BlockError message={t("error")} retry={t("retry")} href={retryHref} />}</Card>
    </Section>
  );
}

function Content({ weight }: { weight: WeightModel | null }) {
  const t = useTranslations("Progress.weight");
  if (weight === null) {
    return (
      <>
        <div className="flex flex-col gap-1">
          <p className="font-display text-section font-semibold tracking-tight text-ink">{t("emptyTitle")}</p>
          <p className="text-sm text-gray">{t("emptyText")}</p>
        </div>
        <TextLink href="/app/check-in" className="self-start">
          {t("add")}
        </TextLink>
      </>
    );
  }
  const period = t(`periodName.${weight.period}`);
  const chart = weight.chart;
  // When the read hit its limit the name of the picture and the caption of the table say it too, not only the visible note
  const label = chart ? t(weight.truncated ? "chartLabelPartial" : "chartLabel", { period, count: weight.count, low: chart.low, high: chart.high }) : "";
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <dl className="flex min-w-0 flex-col gap-1">
          <dt className="text-sm font-semibold uppercase tracking-[0.06em] text-gray">{t("label")}</dt>
          <dd className="font-display text-title font-bold tracking-tight tabular-nums text-ink [overflow-wrap:anywhere]">{weight.value}</dd>
          <dd className="text-sm text-gray">{weight.ago === null ? t("dateOnly", { day: weight.day }) : t("date", { day: weight.day, days: weight.ago })}</dd>
        </dl>
        <SegmentedControl
          label={t("periodLabel")}
          compact
          options={WEIGHT_PERIODS.map((option) => ({ href: progressHref({ period: option.key, sleep: weight.sleepPeriod }, "weight"), label: t(`periodShort.${option.key}`), current: option.key === weight.period }))}
        />
      </div>

      {chart ? (
        <>
          <LineChart
            geometry={chart.geometry}
            box={chart.box}
            label={label}
            axis={{ yLabels: chart.yLabels, xLabels: chart.xLabels, unitLabel: t("axisUnit", { unit: weight.unit }), longDates: chart.longDates }}
            className="h-44 sm:h-56 lg:h-64"
          />
          <p className="text-sm text-gray">{t(weight.truncated ? "rangePartial" : "range", { period, count: weight.count, low: chart.low, high: chart.high, minRange: weight.minRange })}</p>
          <details className="text-base">
            <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-royal underline">{t("values")}</summary>
            <table className="mt-1 w-full text-left text-sm">
              <caption className="sr-only">{label}</caption>
              <thead>
                <tr>
                  <th scope="col" className="py-2 pr-3 font-semibold text-gray">
                    {t("columnDate")}
                  </th>
                  <th scope="col" className="py-2 text-right font-semibold text-gray">
                    {t("columnWeight")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {chart.rows.map((row) => (
                  <tr key={row.day} className="border-t border-gray/25">
                    <td className="py-2 pr-3 text-gray">{row.day}</td>
                    <td className="py-2 text-right font-semibold tabular-nums text-ink">{row.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      ) : (
        <p className="max-w-prose text-base text-gray">{weight.count === 0 ? t("noneInPeriod", { period }) : t("oneInPeriod", { period })}</p>
      )}
      {weight.truncated ? <p className="text-sm text-gray">{t("truncated")}</p> : null}

      <div className="flex flex-wrap gap-x-6">
        <TextLink href="/app/check-in">{t("update")}</TextLink>
        <TextLink href="/app/account#settings">{t("hide")}</TextLink>
      </div>
    </>
  );
}
