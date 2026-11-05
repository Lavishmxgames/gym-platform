import { readFileSync } from "node:fs";
import { join } from "node:path";
import { estimateTextWidth } from "@gym/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { chartTheme } from "@/lib/chart-theme";
import { ProgressChart } from "./progress-chart";

const render = (points: { day: string; value: number }[]) =>
  renderToStaticMarkup(
    createElement(ProgressChart, {
      id: "c1",
      title: "Estimated 1RM (kg)",
      summary: "2 days. From 100 kg to 110 kg",
      points,
      locale: "en",
      formatValue: (value: number) => `${value} kg`,
    }),
  );

const two = [
  { day: "2026-11-01", value: 100 },
  { day: "2026-11-08", value: 110 },
];

describe("ProgressChart", () => {
  it("is one image named by the visible caption, with no second title to announce", () => {
    const html = render(two);
    expect(html).toMatch(/<svg[^>]*role="img"/);
    expect(html).toContain('aria-labelledby="c1-title"');
    expect(html).toMatch(/<figcaption id="c1-title"[^>]*>Estimated 1RM \(kg\)<\/figcaption>/);
    expect(html).not.toContain("<title");
    expect(html).toContain('aria-describedby="c1-summary"');
    expect(html).toContain('<p id="c1-summary"');
    expect(html).toContain("2 days. From 100 kg to 110 kg");
  });

  it("writes the values and the dates, so the meaning is not only the line or its colour", () => {
    const html = render(two);
    expect(html).toContain("110 kg");
    expect(html).toContain("100 kg");
    expect(html).toContain("Nov 1, 2026");
    expect(html).toContain("Nov 8, 2026");
    expect(html).toContain("<circle");
    expect(html).toContain("<path");
  });

  it("scales with the screen and has no script, no animation and no fixed size", () => {
    const html = render(two);
    expect(html).toContain('viewBox="0 0 320 190"');
    expect(html).toContain("w-full");
    expect(html).not.toMatch(/<script|<animate|<set\b|animation|transition|\swidth="/);
  });

  it("feeds the SVG short labels and keeps every one inside the picture at 320 px", () => {
    const big = [
      { day: "2026-11-01", value: 9500.5 },
      { day: "2026-11-08", value: 123456.7 },
    ];
    const html = renderToStaticMarkup(
      createElement(ProgressChart, { id: "c2", title: "Volume", summary: "long summary stays outside the picture", points: big, locale: "en", formatValue: (value: number) => `${new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(value)} kg` }),
    );
    const svg = html.slice(html.indexOf("<svg"), html.indexOf("</svg>"));
    const texts = [...svg.matchAll(/<text x="([\d.]+)"[^>]*text-anchor="(\w+)"[^>]*>([^<]*)<\/text>/g)].map((m) => ({ x: Number(m[1]), anchor: m[2]!, text: m[3]! }));
    expect(texts.length).toBeGreaterThan(4);
    for (const { x, anchor, text } of texts) {
      expect(text.length, text).toBeLessThanOrEqual(14);
      expect(text).not.toMatch(/lifted|levantados/);
      const width = estimateTextWidth(text, 11, true);
      const left = anchor === "end" ? x - width : anchor === "middle" ? x - width / 2 : x;
      const right = anchor === "end" ? x : anchor === "middle" ? x + width / 2 : x + width;
      expect(left, text).toBeGreaterThanOrEqual(0);
      expect(right, text).toBeLessThanOrEqual(320);
    }
    expect(html).toContain("123,456.7 kg");
  });

  it("draws one point without a line, and nothing for no points", () => {
    const one = render([{ day: "2026-11-01", value: 100 }]);
    expect(one).toContain("<circle");
    expect(one).not.toContain("<path");
    expect(render([])).toBe("");
  });

  it("takes every colour from the theme file, none is written in the component", () => {
    const html = render(two);
    for (const classes of Object.values(chartTheme)) {
      for (const name of classes.split(" ")) expect(html).toContain(name);
    }
    const source = readFileSync(join(import.meta.dirname, "progress-chart.tsx"), "utf8");
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:stroke|fill)-(?:[a-z]+-\d{2,3})|rgb\(|hsl\(/);
  });

  it("keeps the text colours at a readable contrast: dark neutrals and a dark blue", () => {
    // 700 and 900 shades on white are above 4.5 to 1, 300 and 500 are only for lines
    expect(chartTheme.axisText).toMatch(/-(700|800|900)$/);
    expect(chartTheme.valueText).toMatch(/-(700|800|900)$/);
    expect(chartTheme.line).toMatch(/-(600|700|800|900)$/);
  });
});
