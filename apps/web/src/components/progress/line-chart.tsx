import type { LineBox, LineGeometry } from "@/lib/progress-data";

/** Above this many points the chart draws the line only, a dot per record would crowd it */
export const MAX_DOTS = 40;

/**
 * One neutral royal line drawn on the server as SVG, no client JavaScript and nothing that moves. It serves the large weight chart
 * and the small chart of each exercise. Nothing in it judges: one colour, no goal line, no arrow, no change, and the
 * segments are straight lines between real records, never smoothed, so nothing is invented between two points.
 *
 * With `axis` it also draws the tint fill under the line and the guide lines, and writes the numbers of the vertical axis and
 * four dates under the picture. That is the exception of ADR 0014 for the large weight chart only. The numbers are real text
 * of 14 px outside the SVG (an SVG scales its text down on a phone), placed with the layout and never with a style attribute:
 * the guide lines are evenly spaced, so the labels are spread with `justify-between`, and the dates sit at 0, 1/3, 2/3 and the end.
 *
 * The SVG is stretched to its box (`preserveAspectRatio="none"`), so the lines use `non-scaling-stroke` and a dot is a zero
 * length segment with round caps, which stays round at any stretch. The picture is one image for assistive technology with the
 * `label` (the summary of the period), and the labels around it are hidden from it: the same values are in the table that follows.
 */
export function LineChart({
  geometry,
  box,
  label,
  axis,
  className,
}: {
  geometry: LineGeometry;
  box: LineBox;
  label: string;
  axis?: { yLabels: string[]; xLabels: string[]; unitLabel: string; longDates: boolean } | undefined;
  /** Height of the picture, by breakpoint */
  className: string;
}) {
  const showDots = geometry.dots.length <= MAX_DOTS;
  const picture = (
    <svg viewBox={`0 0 ${box.width} ${box.height}`} preserveAspectRatio="none" role="img" aria-label={label} className={`block w-full min-w-0 overflow-visible ${className}`}>
      {axis
        ? geometry.ticks.map((tick) => <line key={tick.value} x1={0} x2={box.width} y1={tick.y} y2={tick.y} strokeWidth={1} vectorEffect="non-scaling-stroke" data-grid="" className="stroke-gray/25" />)
        : null}
      <line x1={0} x2={box.width} y1={box.height} y2={box.height} strokeWidth={1} vectorEffect="non-scaling-stroke" className="stroke-gray/40" />
      {axis ? <path d={geometry.area} stroke="none" data-area="" className="fill-tint" /> : null}
      <path d={geometry.path} fill="none" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" className="stroke-royal" />
      {showDots
        ? geometry.dots.map((dot, index) => (
            <path
              key={dot.day}
              d={`M${dot.x} ${dot.y}h0.01`}
              fill="none"
              strokeWidth={index === geometry.dots.length - 1 ? 10 : 7}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              data-day={dot.day}
              className="stroke-royal"
            />
          ))
        : null}
    </svg>
  );
  if (!axis) return picture;
  const [first, second, third, last] = axis.xLabels;
  return (
    <div className="flex flex-col gap-1">
      <p aria-hidden="true" className="text-sm font-semibold text-gray">
        {axis.unitLabel}
      </p>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
        {/* The labels stand on the guide lines: the picture has 10 px above and below, as high as half a line of text */}
        <ol aria-hidden="true" className="flex flex-col justify-between text-right text-sm leading-5 tabular-nums text-gray" data-yaxis="">
          {axis.yLabels.map((text, index) => (
            <li key={`${index}-${text}`}>{text}</li>
          ))}
        </ol>
        <div className="my-2.5 min-w-0">{picture}</div>
        <span aria-hidden="true" />
        <div aria-hidden="true" className="relative h-6 text-sm text-gray" data-xaxis="">
          <span className="absolute left-0 top-0">{first}</span>
          <span className={`absolute left-1/3 top-0 -translate-x-1/2 whitespace-nowrap ${axis.longDates ? "max-sm:hidden" : ""}`}>{second}</span>
          <span className={`absolute left-2/3 top-0 -translate-x-1/2 whitespace-nowrap ${axis.longDates ? "max-sm:hidden" : ""}`}>{third}</span>
          <span className="absolute right-0 top-0 whitespace-nowrap">{last}</span>
        </div>
      </div>
    </div>
  );
}
