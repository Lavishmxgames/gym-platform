/**
 * Every colour and size of the progress charts lives here, so the design system (issue 84) can re-theme them in
 * one place. They are Tailwind classes applied to SVG parts. Keep the contrast: text at least 4.5 to 1 against
 * the page, lines and markers at least 3 to 1. Meaning never rests on colour alone, the charts also carry
 * numbers, labels and a table.
 */
export const chartTheme = {
  /** The line of the series */
  line: "stroke-blue-700",
  /** The dots on the line, with a ring of the page colour so they stand out over the line */
  marker: "fill-blue-700 stroke-white",
  /** Horizontal guide lines, decorative: the values are written next to them */
  grid: "stroke-neutral-300",
  /** The baseline of the plot */
  axis: "stroke-neutral-500",
  /** Numbers and dates on the axes */
  axisText: "fill-neutral-700",
  /** The label of the last value, the one that matters most */
  valueText: "fill-neutral-900",
} as const;

/** Box of the chart in SVG units. The SVG scales to the width of the screen, 11 units of text are 11 px at 320 px. */
export const chartLayout = {
  width: 320,
  height: 190,
  margin: { top: 22, right: 14, bottom: 30, left: 46 },
} as const;
