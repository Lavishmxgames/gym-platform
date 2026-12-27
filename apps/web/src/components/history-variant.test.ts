import { buildHistory, type ExerciseLoadSource, type HistorySet } from "@gym/shared";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import { HistoryVariant, MAX_SET_ROWS } from "./history-variant";

let n = 0;
const set = (overrides: Partial<HistorySet> = {}): HistorySet => {
  n += 1;
  return {
    id: `s${n}`,
    day: "2026-11-01",
    createdAt: `2026-11-01T10:${String(n % 60).padStart(2, "0")}:00Z`,
    setNumber: n,
    measure: "reps",
    reps: 5,
    loadKg: 100,
    enteredValue: 100,
    enteredUnit: "kg",
    rpe: null,
    loadRule: "total",
    perSide: false,
    ...overrides,
  };
};

function render(sets: HistorySet[], unit: "kg" | "lb" = "kg", locale: "en" | "es" = "en", exercise: ExerciseLoadSource = {}) {
  const [variant] = buildHistory(sets);
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === "en" ? en : es,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: createElement(HistoryVariant, { variant: variant!, exercise, unit, locale, index: 0 }),
    }),
  );
}

const weighted = [
  set({ day: "2026-11-01", loadKg: 100, reps: 5, enteredValue: 100 }),
  set({ day: "2026-11-08", loadKg: 105, reps: 5, enteredValue: 105 }),
  set({ day: "2026-11-15", loadKg: 110, reps: 3, enteredValue: 110 }),
];

describe("HistoryVariant", () => {
  it("shows distance, time and pace of a run, in both languages, and no time where none was saved", () => {
    const run = set({ measure: "meters", reps: 5000, durationSeconds: 1745, loadKg: null, enteredValue: null, enteredUnit: null });
    for (const locale of ["en", "es"] as const) expect(render([run], "kg", locale, { equipment: "bodyweight" })).toContain("5000 m · 29:05 · 5:49 /km");
    expect(render([{ ...run, durationSeconds: null }], "kg", "en", { equipment: "bodyweight" })).not.toContain("/km");
  });

  it("shows records, three charts and the tables, in kilograms", () => {
    const html = render(weighted);
    expect(html).toContain("Best sets");
    expect(html).toContain("Heaviest set");
    expect(html).toContain("Best estimated 1RM");
    expect(html).toContain("Most volume in a day");
    expect(html.match(/role="img"/g)).toHaveLength(3);
    expect(html).toContain("Estimated 1RM (kg)");
    expect(html).toContain("110 kg × 3");
    // The table by day is the text alternative of every chart: one row for each day
    expect(html.match(/<table/g)).toHaveLength(2);
    expect(html).toContain("By day, newest first");
    expect(html.indexOf("Nov 15, 2026")).toBeLessThan(html.indexOf("Nov 1, 2026"));
  });

  it("describes each chart in words with start, end, extremes and change", () => {
    const html = render(weighted);
    expect(html).toMatch(/3 days\. From 100 kg on Nov 1, 2026 to 110 kg on Nov 15, 2026, change \+10 kg\. Lowest 100 kg, highest 110 kg/);
  });

  it("shows pounds in the unit of the person, keeping what was typed in pounds", () => {
    const html = render(
      [set({ loadKg: 61.235, enteredValue: 135, enteredUnit: "lb", reps: 5 }), set({ day: "2026-11-08", loadKg: 63.503, enteredValue: 140, enteredUnit: "lb", reps: 5 })],
      "lb",
    );
    expect(html).toContain("135 lb × 5");
    expect(html).toContain("Estimated 1RM (lb)");
    expect(html).not.toContain(" kg");
    expect(html).not.toContain("135.01");
  });

  it("converts a set typed in kilograms when the person works in pounds", () => {
    const html = render([set({ loadKg: 60, enteredValue: 60, enteredUnit: "kg", reps: 5 })], "lb");
    expect(html).toContain("132.5 lb × 5");
  });

  it("labels how the load is read and does not estimate a 1RM added to body weight", () => {
    const html = render([set({ loadRule: "added_to_bodyweight", loadKg: 20, reps: 6 }), set({ loadRule: "added_to_bodyweight", loadKg: 25, reps: 6, day: "2026-11-08" })]);
    expect(html).toContain("added to body weight");
    expect(html).not.toContain("Estimated 1RM");
    expect(html).not.toContain("Best estimated 1RM");
    expect(html).toContain("Heaviest set per day");
  });

  it("shows time with its unit and each side, and no volume or estimate", () => {
    const html = render([set({ measure: "seconds", reps: 30, loadKg: null, enteredValue: null, enteredUnit: null, perSide: true }), set({ measure: "seconds", reps: 45, loadKg: null, enteredValue: null, enteredUnit: null, perSide: true, day: "2026-11-08" })]);
    expect(html).toContain("Time · each side");
    expect(html).toContain("45 s");
    expect(html).toContain("Best set per day (Time)");
    expect(html).not.toContain("Volume");
    expect(html).not.toContain("1RM");
  });

  it("shows bodyweight repetitions", () => {
    const html = render([set({ loadKg: null, enteredValue: null, enteredUnit: null, reps: 12 })]);
    expect(html).toContain("bodyweight × 12");
    expect(html).toContain("One day: 12 on Nov 1, 2026");
  });

  it("reads a set with no weight on an externally loaded exercise as its repetitions alone, in both languages (issue 315)", () => {
    const sets = [set({ loadKg: null, enteredValue: null, enteredUnit: null, reps: 12 })];
    for (const [locale, wrong] of [["en", "bodyweight"], ["es", "peso corporal"]] as const) {
      const html = render(sets, "kg", locale, { equipment: "machine" });
      expect(html).not.toContain(wrong);
      expect(html).toContain(">12 reps<");
      expect(render(sets, "kg", locale, { equipment: "bodyweight" })).toContain(`${wrong} × 12`);
    }
  });

  for (const loadRule of ["total", "unknown"] as const) {
    it(`words neither a weight nor bodyweight on a bike or a rope, with the load rule ${loadRule} (issues 338 and 344)`, () => {
      const none = { loadKg: null, enteredValue: null, enteredUnit: null, loadRule };
      for (const equipment of ["bike", "jump_rope", "battle_rope"]) {
        for (const [locale, wrong] of [["en", "bodyweight"], ["es", "peso corporal"]] as const) {
          const reps = render([set({ ...none, reps: 12 })], "kg", locale, { equipment });
          expect(reps).not.toContain(wrong);
          expect(reps).toContain(">12 reps<");
          const timed = render([set({ ...none, measure: "seconds", reps: 45 })], "kg", locale, { equipment });
          expect(timed).not.toContain(wrong);
          expect(timed).toContain(">45 s<");
        }
      }
    });
  }

  it("makes the tables reachable by keyboard and readable by screen readers", () => {
    const html = render(weighted);
    expect(html).toMatch(/role="region"[^>]*tabindex="0"/);
    expect(html).toContain('scope="col"');
    expect(html).toContain('scope="row"');
    expect(html).toMatch(/<details>\s*<summary/);
  });

  it("puts sets with no program line in a variant of their own, with a note and no estimate or volume", () => {
    const html = render([set({ loadRule: "unknown", loadKg: 100, reps: 5 }), set({ loadRule: "unknown", loadKg: 105, enteredValue: 105, reps: 5, day: "2026-11-08" })]);
    expect(html).toContain("load rule unknown");
    expect(html).toContain("how the load is read");
    expect(html).toContain("Heaviest set");
    expect(html).toContain("Heaviest set per day");
    // The note explains the absence, so it is taken out before looking for estimates and volume
    expect(html.replace(/<p class="text-xs[^>]*>These sets[^<]*<\/p>/, "")).not.toMatch(/1RM|Volume|lifted/);
    expect(html.match(/role="img"/g)).toHaveLength(1);
    expect(html).toContain("<table");
    const es = render([set({ loadRule: "unknown" })], "kg", "es");
    expect(es).toContain("regla de carga desconocida");
  });

  it("keeps the long wording for the summary and uses short labels in the chart", () => {
    const heavy = Array.from({ length: 3 }, (_, i) => set({ day: `2026-11-0${i + 1}`, loadKg: 200, reps: 12, enteredValue: 200 }));
    const html = render([...heavy, ...heavy.map((s) => set({ ...s, day: s.day }))]);
    const svgs = html.match(/<svg[\s\S]*?<\/svg>/g) ?? [];
    expect(svgs.length).toBeGreaterThan(0);
    for (const svg of svgs) expect(svg).not.toMatch(/lifted/);
    expect(html).toMatch(/<p id="variant-0-volume-summary"[^>]*>[^<]*lifted/);
  });

  it("has no forms and no script", () => {
    const html = render(weighted);
    expect(html).not.toMatch(/<form|<script|<input/);
  });

  it("caps the list of sets and says so", () => {
    const many = Array.from({ length: MAX_SET_ROWS + 5 }, (_, i) => set({ day: "2026-11-01", setNumber: i + 1 }));
    const html = render(many);
    expect(html).toContain(`Showing ${MAX_SET_ROWS} of ${MAX_SET_ROWS + 5} sets`);
  });

  it("is translated to Spanish", () => {
    const html = render(weighted, "kg", "es");
    expect(html).toContain("Mejores series");
    expect(html).toContain("1RM estimado");
    expect(html).toMatch(/3 días\. De 100 kg el/);
  });
});
