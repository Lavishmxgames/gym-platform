import { useTranslations } from "next-intl";
import { WEIGHT_SPARK_BOX, WEIGHT_TREND_DAYS } from "@/lib/dashboard-data";
import type { WeightTrendModel } from "./types";

const { width, height, pad } = WEIGHT_SPARK_BOX;

/**
 * The weights of the last 90 days as one neutral royal line with small dots, drawn on the server. Nothing in it judges:
 * no goal line, no area, no axis numbers, no arrow, no change since the last weight, no colour but royal. The range is
 * written as text under the drawing, and every value is in a table inside a details element, so the picture is never
 * the only way to read the data. See ADR 0014, "Dashboard key data", now shown in Progress (issue 132).
 */
export function WeightSparkline({ trend }: { trend: WeightTrendModel }) {
  const t = useTranslations("Progress.weight");
  const label = t("chartLabel", { count: trend.count, low: trend.low, high: trend.high, days: WEIGHT_TREND_DAYS });
  const baseline = height - pad + 2;
  return (
    <div className="flex flex-col gap-2">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="block h-auto w-full max-w-xl">
        <line x1={0} x2={width} y1={baseline} y2={baseline} strokeWidth={1} className="stroke-gray/40" />
        <path d={trend.path} fill="none" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" className="stroke-royal" />
        {trend.dots.map((dot) => (
          <circle key={dot.day} cx={dot.x} cy={dot.y} r={3.5} className="fill-royal" />
        ))}
      </svg>
      <p className="text-sm text-gray">{t("range", { count: trend.count, low: trend.low, high: trend.high, days: WEIGHT_TREND_DAYS })}</p>
      <details className="text-base">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-royal underline">{t("values")}</summary>
        <table className="mt-1 w-full text-left text-sm">
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr>
              <th scope="col" className="py-1 pr-3 font-semibold text-gray">
                {t("columnDate")}
              </th>
              <th scope="col" className="py-1 font-semibold text-gray">
                {t("columnWeight")}
              </th>
            </tr>
          </thead>
          <tbody>
            {trend.rows.map((row) => (
              <tr key={row.day} className="border-t border-gray/25">
                <td className="py-1 pr-3 text-gray">{row.day}</td>
                <td className="py-1 font-semibold text-ink">{row.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
