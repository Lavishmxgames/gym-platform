import { estimateTextWidth, layoutChart, type ChartPoint } from "@gym/shared";
import { chartLayout, chartTheme } from "@/lib/chart-theme";
import { formatShortDay } from "@/lib/format";

type Props = {
  /** Unique on the page, it links the text to the picture */
  id: string;
  title: string;
  /** What the chart says in words: start, end, extremes and change. Visible, and the description of the picture */
  summary: string;
  points: readonly ChartPoint[];
  locale: string;
  /** Short text of a value with its unit, for the axis and the last point: "12,000 kg", nothing longer */
  formatValue: (value: number) => string;
  /** Whole numbers only on the axis, for seconds, meters and reps */
  integerAxis?: boolean;
};

const FONT = 11;

/**
 * A line chart drawn as plain SVG on the server: no chart library and no client JavaScript. It has no
 * animation, so there is nothing to turn off for people who ask for reduced motion. The numbers are written
 * on the axes and on the last point, and the page also lists every value in a table, so the chart is never
 * the only way to read the data. The picture is a single image for assistive technology, described by the
 * visible summary.
 */
export function ProgressChart({ id, title, summary, points, locale, formatValue, integerAxis = false }: Props) {
  const { width, height } = chartLayout;
  // The left margin grows with the longest axis label, so a long number is never cut at the edge of the picture
  const probe = layoutChart(points, chartLayout, { integer: integerAxis });
  const widest = Math.max(0, ...probe.yTicks.map((tick) => estimateTextWidth(formatValue(tick.value), FONT)));
  const margin = { ...chartLayout.margin, left: Math.max(chartLayout.margin.left, widest + 12) };
  const layout = { width, height, margin };
  const geometry = layoutChart(points, layout, { integer: integerAxis });
  const first = geometry.points[0];
  const last = geometry.points[geometry.points.length - 1];
  if (!first || !last) return null;
  const baseline = height - margin.bottom;
  // The label of the last point is centred over it, then pushed inside the box when it would cross an edge
  const lastText = formatValue(last.value);
  const half = estimateTextWidth(lastText, FONT, true) / 2;
  const labelX = Math.min(Math.max(last.x, half + 2), width - half - 2);

  return (
    <figure className="flex flex-col gap-1">
      <figcaption id={`${id}-title`} className="text-sm font-medium">
        {title}
      </figcaption>
      <p id={`${id}-summary`} className="text-xs text-neutral-700">
        {summary}
      </p>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-labelledby={`${id}-title`} aria-describedby={`${id}-summary`} className="h-auto w-full max-w-md">
        {geometry.yTicks.map((tick) => (
          <g key={tick.value}>
            <line x1={margin.left} x2={width - margin.right} y1={tick.y} y2={tick.y} strokeWidth={1} className={chartTheme.grid} />
            <text x={margin.left - 6} y={tick.y} textAnchor="end" dominantBaseline="middle" fontSize={11} className={chartTheme.axisText}>
              {formatValue(tick.value)}
            </text>
          </g>
        ))}
        <line x1={margin.left} x2={width - margin.right} y1={baseline} y2={baseline} strokeWidth={1} className={chartTheme.axis} />
        {geometry.path ? <path d={geometry.path} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={chartTheme.line} /> : null}
        {geometry.points.map((point) => (
          <circle key={point.day} cx={point.x} cy={point.y} r={3.5} strokeWidth={1.5} className={chartTheme.marker} />
        ))}
        <text x={labelX} y={last.y - 9} textAnchor="middle" fontSize={FONT} fontWeight={600} className={chartTheme.valueText}>
          {lastText}
        </text>
        <text x={margin.left} y={height - 8} textAnchor="start" fontSize={11} className={chartTheme.axisText}>
          {formatShortDay(first.day, locale)}
        </text>
        {geometry.points.length > 1 ? (
          <text x={width - margin.right} y={height - 8} textAnchor="end" fontSize={11} className={chartTheme.axisText}>
            {formatShortDay(last.day, locale)}
          </text>
        ) : null}
      </svg>
    </figure>
  );
}
