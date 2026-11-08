import { layoutChart, type ChartPoint } from "@gym/shared";

const LAYOUT = { width: 400, height: 130, margin: { top: 16, right: 18, bottom: 16, left: 18 } } as const;

/**
 * A small line chart as plain SVG, drawn on the server with no client JavaScript and no motion. It is one image for
 * assistive technology: `label` says the values, and the caller also writes the same values as visible text, so the
 * chart is never the only way to read them. Line and dots are royal on surface, about 9 to 1.
 */
export function MiniLineChart({ points, label, integer = false }: { points: readonly ChartPoint[]; label: string; integer?: boolean }) {
  const geometry = layoutChart(points, LAYOUT, { integer });
  if (geometry.points.length === 0) return null;
  const baseline = LAYOUT.height - LAYOUT.margin.bottom + 6;
  return (
    <svg viewBox={`0 0 ${LAYOUT.width} ${LAYOUT.height}`} role="img" aria-label={label} className="block h-auto w-full">
      <line x1={0} x2={LAYOUT.width} y1={baseline} y2={baseline} strokeWidth={1} className="stroke-gray/40" />
      {geometry.path ? <path d={geometry.path} fill="none" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" className="stroke-royal" /> : null}
      {geometry.points.map((point) => (
        <circle key={point.day} cx={point.x} cy={point.y} r={5} className="fill-royal" />
      ))}
    </svg>
  );
}
