import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../../messages/en.json";
import es from "../../../../../messages/es.json";

// Progress as a dashboard (issue 134): four summary cards, the weight with its period, the workouts per week, the maxes and
// a small chart per exercise. Each block has data, empty and error states, and fails on its own. The weight is not read and not
// drawn when the person hides it (ADR 0017). Progress reads: there is no filled button.

type Result = { data?: unknown; error?: unknown; count?: number };
type Call = { method: string; args: unknown[] };

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  redirect: vi.fn(),
  locale: "en",
  results: new Map<string, Result[]>(),
  recorded: [] as { table: string; calls: Call[] }[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    from: (table: string) => {
      const calls: Call[] = [];
      mocks.recorded.push({ table, calls });
      const result = mocks.results.get(table)?.shift() ?? { data: [] };
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "neq", "gte", "lte", "not", "is", "in", "order", "limit", "range", "maybeSingle"]) {
        builder[method] = (...args: unknown[]) => {
          calls.push({ method, args });
          return builder;
        };
      }
      builder.then = (resolve: (value: unknown) => unknown) => resolve({ error: null, ...result });
      return builder;
    },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, Link: "a" }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  return {
    getTranslations: async (namespace: string) => createTranslator({ locale: mocks.locale, messages: mocks.locale === "es" ? es : en, namespace } as never) as unknown,
  };
});

import ProgressPage from "./page";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const user = id(1);
const squat = id(7);
const bench = id(8);
const row = id(9);

const profile = (unit = "kg", hide = false) => ({ display_name: null, locale: "en", weight_unit: unit, distance_unit: "km", timezone: "UTC", hide_weight: hide });
const exerciseRow = (n: number, slug: string, en_: string, es_: string) => ({ id: id(n), slug, category: "strength", default_bar_id: null, exercise_translations: [{ locale: "en", name: en_ }, { locale: "es", name: es_ }] });
const exercises = [exerciseRow(7, "back-squat", "Back squat", "Sentadilla trasera"), exerciseRow(8, "bench", "Bench press", "Press de banca"), exerciseRow(9, "row", "Barbell row", "Remo con barra")];
const maxRow = (n: number, exerciseId: string, kg: number, day: string) => ({ id: id(400 + n), exercise_id: exerciseId, value_kg: kg, entered_value: kg, entered_unit: "kg", bar_id: null, measured_on: day, source: "test", created_at: `${day}T10:00:00Z`, corrects_id: null });
const weights = (...list: [string, number][]) => list.map(([measured_on, weight_kg], index) => ({ id: id(600 + index), measured_on, weight_kg }));
let setCount = 0;
const setRow = (exerciseId: string, day: string, kg: number | null, extra: Record<string, unknown> = {}) => ({
  id: id(2000 + setCount++),
  exercise_id: exerciseId,
  measure: "reps",
  set_number: 1,
  reps: 5,
  load_kg: kg,
  entered_value: kg,
  entered_unit: kg === null ? null : "kg",
  rpe: null,
  created_at: `${day}T10:00:00Z`,
  workout_logs: { performed_on: day },
  load_rule: "total",
  per_side: false,
  ...extra,
});
/** The sets come newest first, as the query asks for them */
const newestFirst = <T extends { created_at: string }>(list: T[]) => [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));

// Today is Wednesday 2026-11-04. The week in progress starts on Monday 2026-11-02, the first of the eight weeks on 2026-09-14
const squatSets = [setRow(squat, "2026-10-06", 80), setRow(squat, "2026-10-13", 82.5), setRow(squat, "2026-10-20", 85), setRow(squat, "2026-10-27", 90), setRow(squat, "2026-11-01", 100)];
const benchSets = [setRow(bench, "2026-10-25", 60), setRow(bench, "2026-11-02", 62.5)];
const finishedDays = ["2026-11-03", "2026-11-02", "2026-10-30", "2026-10-28", "2026-10-20", "2026-10-06", "2026-09-15"].map((performed_on, index) => ({ id: id(800 + index), performed_on }));

function seed(over: Record<string, Result[]> = {}) {
  mocks.results.clear();
  const trend = weights(["2026-09-10", 82], ["2026-10-10", 80.1], ["2026-11-03", 79]);
  for (const [table, list] of Object.entries({
    profiles: [{ data: profile() }],
    set_logs: [{ data: newestFirst([...squatSets, ...benchSets]) }],
    exercises: [{ data: exercises }],
    // The latest weight, then the rows of the period
    body_metrics: [{ data: [trend[2]!] }, { data: trend }],
    // The maxes, then their corrections
    one_rep_maxes: [{ data: [maxRow(1, squat, 100, "2026-10-20"), maxRow(2, bench, 80, "2026-10-25")] }, { data: [] }],
    workout_logs: [{ data: finishedDays }],
    daily_check_ins: [{ data: [{ checked_on: "2026-11-04" }, { checked_on: "2026-11-03" }, { checked_on: "2026-11-01" }, { checked_on: "2026-11-01" }] }],
    ...over,
  })) {
    mocks.results.set(table, list);
  }
}

const page = async (locale = "en", search: { period?: string | string[]; sleep?: string | string[] } = {}) => {
  mocks.locale = locale;
  const element = await ProgressPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(search) });
  return renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === "es" ? es : en,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: element,
    }),
  );
};

const region = (html: string, labelledBy: string) => html.match(new RegExp(`<section aria-labelledby="${labelledBy}"[^>]*>([\\s\\S]*?)</section>`))?.[1] ?? "";
const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const callsOf = (table: string) => mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls);
const list = (items: string[], locale = "en") => new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(items);
const dayBefore = (days: number) => new Date(Date.UTC(2026, 10, 4) - days * 86_400_000).toISOString().slice(0, 10);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-04T12:00:00Z"));
  mocks.recorded.length = 0;
  mocks.redirect.mockReset();
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } } });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the page anatomy of Progress", () => {
  it("has one main, one h1 and an h2 for the summary, the weight, the weeks, the maxes, the maxes by month, the loads and the sleep, in that order", async () => {
    seed();
    const html = await page();
    expect(html.match(/<main\b/g)).toHaveLength(1);
    expect(html).toMatch(/<main id="main-content" tabindex="-1"/);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    const ids = ["summary-title", "weight-title", "weeks-title", "maxes-title", "max-months-title", "loads-title", "sleep-title"];
    expect([...html.matchAll(/<h2 id="([^"]+)"/g)].map((match) => match[1])).toEqual(ids);
    for (const heading of ids) expect(html).toContain(`<section aria-labelledby="${heading}"`);
  });

  it("has no filled button: Progress reads", async () => {
    seed({ body_metrics: [{ data: [] }, { data: [] }], one_rep_maxes: [{ data: [] }, { data: [] }] });
    const html = await page();
    expect(html).not.toMatch(/\bbg-(?:accent|primary)\b/);
    expect(html).not.toContain("<button");
  });

  it("uses the palette tokens, no legacy neutral classes, no style attribute and no motion", async () => {
    seed();
    const html = await page();
    expect(html).not.toMatch(/neutral-/);
    expect(html).not.toMatch(/\sstyle=/);
    expect(html).not.toMatch(/\b(?:animate|transition|duration)-/);
    expect(html).not.toMatch(/<(?:script|animate|set)\b/);
  });

  it("never uses the word record or points, in either language", async () => {
    seed();
    expect(text(await page())).not.toMatch(/\brecords?\b|\bpoints?\b/i);
    seed();
    expect(text(await page("es"))).not.toMatch(/\brécords?\b|\bpuntos?\b/i);
  });

  it("says it in Spanish with the word rutina", async () => {
    seed({ set_logs: [{ data: [] }] });
    const html = text(await page("es"));
    expect(html).toContain("Resumen");
    expect(html).toContain("Entrenamientos por semana");
    expect(html).toContain("Cargas por ejercicio");
    expect(html).toContain("Ver mis rutinas");
    expect(html).not.toMatch(/\bentrenamiento semanal|\bplan\b/i);
  });
});

describe("the summary cards", () => {
  const summary = (html: string) => region(html, "summary-title");
  const cards = (html: string) => [...summary(html).matchAll(/<li class="([^"]*)">([\s\S]*?)<\/li>/g)].map((match) => ({ cls: match[1]!, body: text(match[2]!).trim() }));

  it("shows four facts, coloured by position with the palette", async () => {
    seed();
    const found = cards(await page());
    expect(found).toHaveLength(4);
    expect(found.map((card) => card.cls.match(/bg-(?:royal|navy|sky|tint)/)?.[0])).toEqual(["bg-royal", "bg-navy", "bg-sky", "bg-tint"]);
    expect(found[0]!.body).toBe("Latest weight 79 kg Nov 3, 2026");
    expect(found[1]!.body).toBe("Workouts this month 2 finished in November");
    expect(found[2]!.body).toBe("Check-ins this week 3 of 7 days with a check-in");
    expect(found[3]!.body).toBe("Heaviest load, last exercise 62.5 kg Bench press, Nov 2, 2026");
  });

  it("never colours by value: other numbers keep the same colours in the same places", async () => {
    seed({ body_metrics: [{ data: weights(["2026-11-03", 150])  }, { data: weights(["2026-11-03", 150]) }], workout_logs: [{ data: [] }], daily_check_ins: [{ data: [] }] });
    const found = cards(await page());
    expect(found.map((card) => card.cls.match(/bg-(?:royal|navy|sky|tint)/)?.[0])).toEqual(["bg-royal", "bg-navy", "bg-sky", "bg-tint"]);
    expect(found[1]!.body).toContain("0 finished");
    expect(found[2]!.body).toContain("0 of 7");
    expect(summary(await page())).not.toMatch(/\b(?:text|bg|fill|stroke|border)-(?:red|green|amber|yellow|emerald|rose|orange|lime|teal|danger|success)/);
  });

  it("does not count the cards in its subtitle, whatever number of cards is drawn", async () => {
    seed();
    expect(text(summary(await page()))).not.toMatch(/\b(?:four|three|two)\b/i);
    seed({ profiles: [{ data: profile("kg", true) }] });
    expect(text(summary(await page()))).not.toMatch(/\b(?:four|three|two)\b/i);
    seed();
    expect(text(summary(await page("es")))).not.toMatch(/\b(?:cuatro|tres|dos)\b/i);
  });

  it("has light text on royal and navy, ink on sky and navy on tint, all pairs of the contrast table", async () => {
    seed();
    const found = cards(await page());
    expect(found[0]!.cls).toContain("text-surface");
    expect(found[1]!.cls).toContain("text-surface");
    expect(found[2]!.cls).toContain("text-ink");
    expect(found[3]!.cls).toContain("text-navy");
  });

  it("draws three cards with the positions of the row when the weight is hidden", async () => {
    seed({ profiles: [{ data: profile("kg", true) }] });
    const found = cards(await page());
    expect(found.map((card) => card.cls.match(/bg-(?:royal|navy|sky|tint)/)?.[0])).toEqual(["bg-royal", "bg-navy", "bg-sky"]);
    expect(found.map((card) => card.body).join(" ")).not.toMatch(/weight/i);
  });

  it("has an empty state in the weight and in the load card, and an error state in each card on its own", async () => {
    seed({ body_metrics: [{ data: [] }, { data: [] }], set_logs: [{ data: [] }] });
    const empty = cards(await page());
    expect(empty[0]!.body).toContain("No weight logged yet");
    expect(empty[3]!.body).toContain("No loads yet");
    seed({ body_metrics: [{ error: { message: "boom" } }, { data: [] }], workout_logs: [{ error: { message: "boom" } }], daily_check_ins: [{ error: { message: "boom" } }], set_logs: [{ error: { message: "boom" } }] });
    const failed = cards(await page());
    expect(failed).toHaveLength(4);
    for (const card of failed) expect(card.body).toContain("We could not load this");
    seed({ workout_logs: [{ error: { message: "boom" } }] });
    const mixed = cards(await page());
    expect(mixed[0]!.body).toContain("79 kg");
    expect(mixed[1]!.body).toContain("We could not load this");
    expect(mixed[2]!.body).toContain("3 of 7");
  });

  it("counts the check-ins of the last seven days in the day of the person, repeated days once", async () => {
    seed();
    await page();
    const eqs = callsOf("daily_check_ins");
    expect(eqs.find((call) => call.method === "eq")?.args).toEqual(["user_id", user]);
    expect(eqs.find((call) => call.method === "gte")?.args).toEqual(["checked_on", "2026-10-29"]);
    expect(eqs.find((call) => call.method === "lte")?.args).toEqual(["checked_on", "2026-11-04"]);
  });
});

describe("the weight section", () => {
  const weight = (html: string) => region(html, "weight-title");

  it("shows the latest value with its date, the period links, the large neutral chart and the same values as a table", async () => {
    seed();
    const html = weight(await page());
    expect(text(html)).toContain("Latest weight");
    expect(text(html)).toContain("79 kg");
    expect(text(html)).toContain("Nov 3, 2026, yesterday");
    const svg = html.match(/<svg\b[^>]*role="img"[^>]*>/)?.[0] ?? "";
    expect(svg).toContain('aria-label="Weight over the last 3 months: 3 entries, from 79 kg to 82 kg"');
    expect(svg).toContain('preserveAspectRatio="none"');
    expect(html.match(/data-day="/g)).toHaveLength(3);
    expect(html).toContain("stroke-royal");
    expect(html).toContain("fill-tint");
    expect(text(html)).toContain("3 entries in the last 3 months, from 79 kg to 82 kg.");
    expect(text(html)).toContain("The scale is centred on your data and is never less than 2 kg tall");
    expect(html).toContain('href="/app/check-in"');
    expect(html).toContain("<details");
  });

  it("has the table of dates and weights equal to the points that are drawn, newest first", async () => {
    seed();
    const html = weight(await page());
    const table = [...html.matchAll(/<tr[^>]*><td[^>]*>([^<]*)<\/td><td[^>]*>([^<]*)<\/td><\/tr>/g)].map((match) => [match[1], match[2]]);
    expect(table).toEqual([
      ["Nov 3, 2026", "79 kg"],
      ["Oct 10, 2026", "80 kg"],
      ["Sep 10, 2026", "82 kg"],
    ]);
    const days = [...html.matchAll(/data-day="([^"]+)"/g)].map((match) => match[1]);
    expect(days).toEqual(["2026-09-10", "2026-10-10", "2026-11-03"]);
    expect(table).toHaveLength(days.length);
    expect(html).toMatch(/<th scope="col"/);
  });

  it("draws every number of the chart from a real point: the dots map back to the weights and the line is straight", async () => {
    seed({ body_metrics: [{ data: weights(["2026-11-03", 79]) }, { data: weights(["2026-09-10", 82], ["2026-10-01", 80.5], ["2026-10-10", 80], ["2026-11-03", 79]) }] });
    const html = weight(await page());
    const labels = [...(html.match(/data-yaxis="">([\s\S]*?)<\/ol>/)?.[1] ?? "").matchAll(/<li>([^<]*)<\/li>/g)].map((match) => Number(match[1]));
    expect(labels.length).toBeGreaterThanOrEqual(2);
    // From the top to the bottom, round numbers that span the whole box
    expect([...labels].sort((a, b) => b - a)).toEqual(labels);
    const high = labels[0]!;
    const low = labels.at(-1)!;
    expect(low).toBeLessThanOrEqual(79);
    expect(high).toBeGreaterThanOrEqual(82);
    const dots = [...html.matchAll(/d="M([\d.]+) ([\d.]+)h0\.01"[^>]*data-day="([^"]+)"/g)].map((match) => ({ y: Number(match[2]), day: match[3]! }));
    expect(dots.map((dot) => dot.day)).toEqual(["2026-09-10", "2026-10-01", "2026-10-10", "2026-11-03"]);
    const read = dots.map((dot) => high - (dot.y / 300) * (high - low));
    expect(read.map((value) => Math.round(value * 10) / 10)).toEqual([82, 80.5, 80, 79]);
    // Straight segments between real points: only M and L, as many points as dots
    const path = html.match(/<path d="(M[^"]*)" fill="none"/)?.[1] ?? "";
    expect(path).toMatch(/^M[\d.]+ [\d.]+( L[\d.]+ [\d.]+){3}$/);
    expect(path).not.toMatch(/[CQSATHV]/);
  });

  it("keeps a margin and a minimum range of 2 kg, so a quarter of a kilo is not a mountain", async () => {
    seed({ body_metrics: [{ data: weights(["2026-11-03", 80.5]) }, { data: weights(["2026-10-10", 80.25], ["2026-11-03", 80.5]) }] });
    const html = weight(await page());
    const ys = [...html.matchAll(/d="M[\d.]+ ([\d.]+)h0\.01"/g)].map((match) => Number(match[1]));
    expect(Math.abs(ys[0]! - ys[1]!)).toBeLessThan(300 * 0.2);
  });

  it("is a value and a date with no arrow, no change, no goal, no percentage and no colour of judgment", async () => {
    seed();
    const html = weight(await page());
    expect(text(html)).not.toMatch(/[↑↓▲▼↗↘+%]/);
    expect(text(html)).not.toMatch(/\b(arrow|since|change|goal|target|lost|gained|better|worse|up|down)\b/i);
    expect(html).not.toMatch(/\b(?:text|bg|fill|stroke|border)-(?:red|green|amber|yellow|emerald|rose|orange|lime|teal|danger|success)/);
    for (const cls of (html.match(/class="[^"]*"/g) ?? []).join(" ").match(/\b(?:stroke|fill)-[a-z0-9/-]+/g) ?? []) expect(cls).toMatch(/^(stroke|fill)-(royal|tint|gray\/25|gray\/40)$/);
    expect(html.match(/<path\b[^>]*class="stroke-royal"/g)!.length).toBeGreaterThan(1);
    seed();
    expect(text(weight(await page("es")))).not.toMatch(/\b(flecha|desde|cambio|meta|objetivo|bajaste|subiste|mejor|peor)\b/i);
  });

  it("says it in Spanish and shows pounds with their own minimum range for a person who uses them", async () => {
    seed();
    const spanish = text(weight(await page("es")));
    expect(spanish).toContain("3 registros en los últimos 3 meses, de 79 kg a 82 kg");
    expect(spanish).toContain("Peso más reciente");
    expect(spanish).toContain("Ver tabla de fechas y pesos");
    seed({ profiles: [{ data: profile("lb") }] });
    const lb = text(weight(await page()));
    expect(lb).toContain("Latest weight 174 lb");
    expect(lb).toContain("never less than 4 lb tall");
    expect(lb).toContain("Weight in lb");
  });

  it("draws the dates of the axis from the first day of the period to today", async () => {
    seed();
    const html = weight(await page());
    const dates = [...(html.match(/data-xaxis="">([\s\S]*?)<\/div>/)?.[1] ?? "").matchAll(/>([^<]+)<\/span>/g)].map((match) => match[1]);
    expect(dates).toEqual(["Aug 7", "Sep 6", "Oct 5", "Nov 4"]);
  });

  describe("the period", () => {
    const trendCall = () => callsOf("body_metrics").filter((call) => call.method === "gte");

    it("is three months by default and reads the own weights newest first in the day of the person", async () => {
      seed({ profiles: [{ data: { ...profile(), timezone: "Pacific/Auckland" } }] });
      await page();
      const lists = mocks.recorded.filter((entry) => entry.table === "body_metrics").map((entry) => entry.calls);
      expect(lists).toHaveLength(2);
      for (const calls of lists) expect(calls.find((call) => call.method === "eq")?.args).toEqual(["user_id", user]);
      const trend = lists.find((calls) => calls.some((call) => call.method === "gte"))!;
      // 12:00 UTC on the 4th is the 5th in Auckland, and 90 days ending there start on 2026-08-08
      expect(trend.find((call) => call.method === "gte")?.args).toEqual(["measured_on", "2026-08-08"]);
      expect(trend.find((call) => call.method === "lte")?.args).toEqual(["measured_on", "2026-11-05"]);
      expect(trend.find((call) => call.method === "limit")?.args).toEqual([800]);
      for (const calls of lists) {
        expect(calls.filter((call) => call.method === "order").map((call) => call.args)).toEqual([
          ["measured_on", { ascending: false }],
          ["id", { ascending: false }],
        ]);
      }
    });

    it.each([
      ["1m", 30, "the last month"],
      ["3m", 90, "the last 3 months"],
      ["6m", 180, "the last 6 months"],
      ["1y", 365, "the last year"],
    ])("reads %s as %i days and marks it as the current link", async (key, days, name) => {
      seed();
      const html = weight(await page("en", { period: key }));
      expect(trendCall()[0]!.args).toEqual(["measured_on", dayBefore(days - 1)]);
      expect(text(html)).toContain(name);
      const current = [...html.matchAll(/<a [^>]*aria-current="page"[^>]*>([^<]*)<\/a>/g)].map((match) => match[0]);
      expect(current).toHaveLength(1);
      expect(current[0]).toContain(`href="/app/progress?period=${key}"`);
      for (const other of ["1m", "3m", "6m", "1y"]) expect(html).toContain(`href="/app/progress?period=${other}"`);
    });

    it.each([["abc"], [""], ["1M"], ["3m "], ["12m"], ["../../etc"], ["1m;drop table"], ["__proto__"], ["constructor"], [["1m", "1y"]]])("falls back to three months for %j", async (value) => {
      seed();
      const html = weight(await page("en", { period: value as string | string[] }));
      expect(trendCall()[0]!.args).toEqual(["measured_on", "2026-08-07"]);
      expect(html.match(/aria-current="page"/g)).toHaveLength(1);
      expect(html).toMatch(/aria-current="page"[^>]*>3 months/);
      // Nothing the visitor wrote is echoed
      expect(html).not.toContain("drop table");
    });

    it("has links that work without scripts: plain anchors with the period in the query", async () => {
      seed();
      const html = weight(await page());
      expect(html).toContain('<nav aria-label="Period of the chart"');
      expect(html).not.toContain("<script");
      expect(html).not.toContain("onClick");
    });

    it("says it in Spanish", async () => {
      seed();
      const html = text(weight(await page("es", { period: "1y" })));
      expect(html).toContain("1 mes");
      expect(html).toContain("3 meses");
      expect(html).toContain("6 meses");
      expect(html).toContain("1 año");
      expect(html).toContain("el último año");
    });

    it("uses months and years on the axis of a year, so two dates are never the same day of two years", async () => {
      seed();
      const html = weight(await page("en", { period: "1y" }));
      expect(html).toContain("Nov 2025");
      expect(html).toContain("Nov 2026");
    });
  });

  it("draws one entry of a day when there are two, the one with the highest id", async () => {
    const same = [
      { id: id(601), measured_on: "2026-11-03", weight_kg: 80 },
      { id: id(602), measured_on: "2026-11-03", weight_kg: 81 },
      { id: id(603), measured_on: "2026-10-03", weight_kg: 82 },
    ];
    seed({ body_metrics: [{ data: [same[1]!] }, { data: same }] });
    const html = weight(await page());
    expect(html.match(/data-day="/g)).toHaveLength(2);
    expect([...html.matchAll(/<tr[^>]*><td[^>]*>([^<]*)<\/td><td[^>]*>([^<]*)<\/td><\/tr>/g)].map((match) => match[2])).toEqual(["81 kg", "82 kg"]);
  });

  it("draws no chart with one weight in the period, only the value and its date, and says why", async () => {
    const one = weights(["2026-11-03", 79]);
    seed({ body_metrics: [{ data: one }, { data: one }] });
    const html = weight(await page());
    expect(text(html)).toContain("79 kg");
    expect(html).not.toContain('role="img"');
    expect(html).not.toContain("<details");
    expect(text(html)).toContain("With a single entry in the last 3 months no line is drawn");
    // The period links are still there
    expect(html).toContain('href="/app/progress?period=1y"');
  });

  it("says when a period has no weight but an older one exists", async () => {
    seed({ body_metrics: [{ data: weights(["2026-03-01", 79]) }, { data: [] }] });
    const html = weight(await page());
    expect(text(html)).toContain("There is no weight logged in the last 3 months");
    expect(html).not.toContain('role="img"');
  });

  it("has an empty state with a link when there is no weight", async () => {
    seed({ body_metrics: [{ data: [] }, { data: [] }] });
    const html = weight(await page());
    expect(text(html)).toContain("Log your weight");
    expect(text(html)).not.toMatch(/\d/);
    expect(html).toContain('href="/app/check-in"');
    seed({ body_metrics: [{ data: [] }, { data: [] }] });
    expect(text(weight(await page("es")))).toContain("Anota tu peso");
  });

  it("has an error state that does not look like an empty one, and leaves the other blocks alone", async () => {
    seed({ body_metrics: [{ error: { message: "boom" } }, { data: [] }] });
    const html = await page();
    expect(text(weight(html))).toContain("We could not load this block");
    expect(text(weight(html))).not.toContain("Log your weight");
    expect(weight(html)).toContain('href="/app/progress?period=3m"');
    // The retry link keeps the chosen period, in every block that fails
    seed({ body_metrics: [{ error: { message: "boom" } }, { data: [] }], one_rep_maxes: [{ error: { message: "boom" } }, { data: [] }], workout_logs: [{ error: { message: "boom" } }] });
    const kept = await page("en", { period: "1y" });
    for (const section of [weight(kept), region(kept, "maxes-title"), region(kept, "weeks-title"), region(kept, "summary-title")]) expect(section).toContain('href="/app/progress?period=1y"');
    expect(text(region(html, "maxes-title"))).toContain("Back squat");
    expect(text(region(html, "loads-title"))).toContain("Bench press");
    seed({ body_metrics: [{ data: [] }, { error: { message: "boom" } }] });
    expect(text(weight(await page("es")))).toContain("No pudimos cargar este bloque");
  });

  it("notes that the oldest entries are left out when the read hit its limit, and not before", async () => {
    const many = Array.from({ length: 800 }, (_, index) => ({ id: id(5000 + index), measured_on: dayBefore(index % 20), weight_kg: 80 + (index % 3) }));
    seed({ body_metrics: [{ data: [many[0]!] }, { data: many }] });
    expect(text(weight(await page("en", { period: "1y" })))).toContain("more entries than can be read at once");
    seed({ body_metrics: [{ data: [many[0]!] }, { data: many.slice(0, 799) }] });
    expect(text(weight(await page("en", { period: "1y" })))).not.toContain("more entries than can be read at once");
  });

  it("starts the chart at the oldest day that was read when the read was cut, and says so in the name, the caption and the range", async () => {
    const many = Array.from({ length: 800 }, (_, index) => ({ id: id(5000 + index), measured_on: dayBefore(index % 20), weight_kg: 80 + (index % 3) }));
    seed({ body_metrics: [{ data: [many[0]!] }, { data: many }] });
    const html = weight(await page());
    const dates = [...(html.match(/data-xaxis="">([\s\S]*?)<\/div>/)?.[1] ?? "").matchAll(/>([^<]+)<\/span>/g)].map((match) => match[1]);
    // 19 days before the 4th of November is the 16th of October, and the chart does not start at the day 90 days back
    expect(dates[0]).toBe("Oct 16");
    expect(dates.at(-1)).toBe("Nov 4");
    expect(html).toMatch(/role="img" aria-label="Weight over the last 3 months, only the most recent entries: 20 entries/);
    expect(html).toMatch(/<caption class="sr-only">Weight over the last 3 months, only the most recent entries: 20 entries/);
    expect(text(html)).toContain("only the most recent ones that could be read");
    // Not cut: the whole period and the usual name
    seed({ body_metrics: [{ data: [many[0]!] }, { data: many.slice(0, 799) }] });
    const whole = weight(await page());
    expect(whole).not.toContain("only the most recent entries");
    expect([...(whole.match(/data-xaxis="">([\s\S]*?)<\/div>/)?.[1] ?? "").matchAll(/>([^<]+)<\/span>/g)][0]![1]).toBe("Aug 7");
  });

  it("reads a few rows for the latest weight, up to today, and takes the first one that is plausible", async () => {
    const rows = [{ id: id(1), measured_on: "2026-11-04", weight_kg: 1e9 }, { id: id(2), measured_on: "2026-11-02", weight_kg: 79 }];
    seed({ body_metrics: [{ data: rows }, { data: rows }] });
    const html = await page();
    expect(text(weight(html))).toContain("79 kg");
    expect(text(region(html, "summary-title"))).toContain("Latest weight 79 kg Nov 2, 2026");
    const latest = mocks.recorded.filter((entry) => entry.table === "body_metrics")[0]!.calls;
    expect(latest.find((call) => call.method === "lte")?.args).toEqual(["measured_on", "2026-11-04"]);
    expect(latest.find((call) => call.method === "limit")?.args).toEqual([5]);
    expect(html).not.toMatch(/1000000000/);
  });

  it("links to hide the weight at the profile form of the account page", async () => {
    seed();
    const html = weight(await page());
    expect(html).toContain('href="/app/account#settings"');
    expect(html).not.toContain('href="/app/settings"');
  });

  it("shows a long period as a line with no dots, the table still has every day", async () => {
    const year = Array.from({ length: 200 }, (_, index) => ({ id: id(7000 + index), measured_on: dayBefore(index), weight_kg: 80 + (index % 5) / 2 }));
    seed({ body_metrics: [{ data: [year[0]!] }, { data: year }] });
    const html = weight(await page("en", { period: "1y" }));
    expect(html.match(/data-day="/g)).toBeNull();
    expect(html.match(/<tr[^>]*><td/g)).toHaveLength(200);
  });

  describe("hostile or odd weights", () => {
    it("never draws or lists a weight the database would refuse, and never writes NaN or Infinity", async () => {
      const odd = [
        { id: id(1), measured_on: "2026-11-01", weight_kg: 1e9 },
        { id: id(2), measured_on: "2026-11-02", weight_kg: -5 },
        { id: id(3), measured_on: "2026-10-30", weight_kg: 0 },
        { id: id(4), measured_on: "2026-10-20", weight_kg: 79 },
        { id: id(5), measured_on: "2026-10-10", weight_kg: 81 },
      ];
      // The latest weight is a good one, the odd ones are only in the period
      seed({ body_metrics: [{ data: [odd[3]!] }, { data: odd }] });
      const html = await page();
      expect(html).not.toMatch(/NaN|Infinity|undefined|1000000000|1e\+?9/);
      expect(weight(html).match(/data-day="/g)).toHaveLength(2);
      expect(text(weight(html))).not.toMatch(/-5 kg|\b0 kg/);
      // The latest weight is itself refused: the section is the empty state and the card says so
      seed({ body_metrics: [{ data: [odd[0]!] }, { data: odd }] });
      const refused = await page();
      expect(text(weight(refused))).toContain("Log your weight");
      expect(text(region(refused, "summary-title"))).toContain("No weight logged yet");
      expect(refused).not.toMatch(/NaN|Infinity|1000000000/);
    });

    it("fails the weight block alone for a row that is not a number, with a trace and no value in it", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
      seed({ body_metrics: [{ data: weights(["2026-11-03", 79]) }, { data: [{ id: id(1), measured_on: "2026-11-03", weight_kg: "heavy" }] }] });
      const html = await page();
      expect(text(weight(html))).toContain("We could not load this block");
      expect(text(region(html, "maxes-title"))).toContain("Back squat");
      expect(JSON.stringify(spy.mock.calls)).not.toMatch(/heavy/);
      expect(spy.mock.calls.every((call) => call[0] === "block failed")).toBe(true);
      spy.mockRestore();
    });

    it("keeps a day that is not a calendar day out of the page", async () => {
      seed({ body_metrics: [{ data: weights(["2026-11-03", 79]) }, { data: weights(["2026-02-31", 79]) }] });
      const html = await page();
      expect(text(weight(html))).toContain("We could not load this block");
    });

    it("rounds a very long decimal like the check-in page does", async () => {
      seed({ body_metrics: [{ data: weights(["2026-11-03", 79.123456789]) }, { data: weights(["2026-11-03", 79.123456789], ["2026-10-03", 80.987654321]) }] });
      const html = weight(await page());
      expect(text(html)).not.toMatch(/\d\.\d{3,}/);
    });
  });
});

describe("a person who hides their weight (ADR 0017)", () => {
  const weights71 = [{ data: weights(["2026-10-27", 71.3]) }, { data: weights(["2026-10-01", 69.4], ["2026-10-27", 71.3]) }];

  it("draws no weight section, no card, no number and no chart, and does not read the weights, in both languages and every period", async () => {
    for (const locale of ["en", "es"]) {
      for (const period of [undefined, "1m", "1y"]) {
        seed({ profiles: [{ data: profile("kg", true) }], body_metrics: weights71 });
        const html = await page(locale, period ? { period } : {});
        expect(html).not.toContain('id="weight-title"');
        expect(html).not.toMatch(/71[.,]3|69[.,]4|157[.,]2/);
        expect(html).not.toContain("<table");
        expect(html).not.toContain("data-grid");
        expect(html).not.toMatch(/Period of the chart|Periodo de la gráfica/);
        expect(callsOf("body_metrics")).toEqual([]);
        mocks.recorded.length = 0;
      }
    }
  });

  it("keeps the other blocks", async () => {
    seed({ profiles: [{ data: profile("kg", true) }] });
    const html = await page();
    for (const heading of ["summary-title", "weeks-title", "maxes-title", "loads-title"]) expect(html).toContain(`id="${heading}"`);
  });

  it("fails closed when the profile cannot be read as a profile: no weight, no load, no max, and no kilograms", async () => {
    for (const bad of [{ data: { weight_unit: "stone" } }, { error: { message: "boom" } }]) {
      seed({ profiles: [bad], body_metrics: weights71 });
      const html = await page();
      expect(html).not.toContain('id="weight-title"');
      expect(html).not.toMatch(/71[.,]3|69[.,]4/);
      expect(callsOf("body_metrics")).toEqual([]);
      expect(callsOf("set_logs")).toEqual([]);
      // The unit is unknown, so the maxes and the loads say they could not load instead of showing kilograms
      expect(text(region(html, "maxes-title"))).toContain("We could not load this block");
      expect(text(region(html, "loads-title"))).toContain("We could not load this block");
      expect(text(html)).not.toMatch(/\d\s*kg\b/);
      // Nothing by day is shown or read: the day of the person is unknown (UTC would be a guess), so no month count, no week
      // count and no weekly bars
      expect(html).not.toContain('id="summary-title"');
      expect(html).not.toContain('id="weeks-title"');
      expect(callsOf("workout_logs")).toEqual([]);
      expect(callsOf("daily_check_ins")).toEqual([]);
      // A neutral line says the weight cannot be shown, and never a value
      expect(text(html)).toContain("The weight cannot be shown right now.");
      mocks.recorded.length = 0;
    }
    seed({ profiles: [{ data: { weight_unit: "stone" } }], body_metrics: weights71 });
    expect(text(await page("es"))).toContain("No se puede mostrar el peso ahora.");
  });

  it("says nothing about the weight when it is hidden by choice", async () => {
    seed({ profiles: [{ data: profile("kg", true) }] });
    const html = await page();
    expect(text(html)).not.toContain("cannot be shown");
    expect(text(html)).not.toMatch(/weight/i);
    seed({ profiles: [{ data: profile("kg", true) }] });
    expect(text(await page("es"))).not.toMatch(/\bpeso\b/i);
  });

  it("traces a failed block with its name and error code only", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    seed({ body_metrics: [{ error: { code: "42501", message: "secret 79", details: "79 kg" } }, { data: [] }], one_rep_maxes: [{ error: { message: "no code" } }, { data: [] }] });
    await page();
    expect(spy.mock.calls).toEqual([
      ["block failed", { block: "weight", code: "42501" }],
      ["block failed", { block: "maxes", code: "unknown" }],
    ]);
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/secret|79|0000/);
    spy.mockRestore();
  });
});

describe("the workouts per week", () => {
  const weeks = (html: string) => region(html, "weeks-title");

  it("draws eight bars with their numbers, royal for finished weeks and a dashed tint one for the week in progress", async () => {
    seed();
    const html = weeks(await page());
    const bars = [...html.matchAll(/<li class="[^"]*" data-count="(\d+)">([\s\S]*?)<\/li>/g)];
    expect(bars.map((bar) => Number(bar[1]))).toEqual([1, 0, 0, 1, 0, 1, 2, 2]);
    expect(bars.map((bar) => text(bar[2]!).trim())).toEqual(["1", "0", "0", "1", "0", "1", "2", "2"]);
    expect(bars.slice(0, 7).every((bar) => bar[2]!.includes("fill-royal") && !bar[2]!.includes("stroke-dasharray"))).toBe(true);
    expect(bars[7]![2]).toContain('stroke-dasharray="4 3"');
    expect(bars[7]![2]).toContain("fill-tint");
    // The scale starts at zero and goes to six: two workouts are a third of the highest bar
    expect(bars[7]![2]).toMatch(/height="43"/);
    expect(bars[1]![2]).toMatch(/height="2"/);
    expect(html).not.toMatch(/\sstyle=/);
    const labels = (html.match(/<ol aria-hidden="true" class="grid grid-cols-8[^>]*>([\s\S]*?)<\/ol>/)?.[1] ?? "").match(/<li[^>]*>([^<]*)<\/li>/g)!.map((li) => li.replace(/<[^>]*>/g, ""));
    expect(labels).toEqual(["Sep 14", "Sep 21", "Sep 28", "Oct 5", "Oct 12", "Oct 19", "Oct 26", "Nov 2"]);
  });

  it("has a text equivalent that is the name of the image, and a legend with shapes", async () => {
    seed();
    const html = weeks(await page());
    const summary = `Last eight weeks: ${list(["1", "0", "0", "1", "0", "1", "2", "2"])}. The last one is still in progress. The scale goes from 0 to 6.`;
    expect(html).toContain(`role="img" aria-label="${summary}"`);
    expect(text(html)).toContain(summary);
    expect(text(html)).toContain("Finished week");
    expect(text(html)).toContain("Week in progress");
    seed();
    expect(text(weeks(await page("es")))).toContain("Últimas ocho semanas:");
  });

  it("grows the scale for a busy week and leaves out days in the future and before the eight weeks", async () => {
    const busy = Array.from({ length: 9 }, (_, index) => ({ id: id(900 + index), performed_on: "2026-11-03" }));
    seed({ workout_logs: [{ data: [...busy, { id: id(950), performed_on: "2026-12-01" }, { id: id(951), performed_on: "2026-08-01" }] }] });
    const html = weeks(await page());
    expect(html).toContain('data-count="9"');
    expect(text(html)).toContain("The scale goes from 0 to 9");
    expect(html).not.toContain('data-count="10"');
  });

  it("reads only the own finished workouts of the eight weeks", async () => {
    seed();
    await page();
    const calls = callsOf("workout_logs");
    expect(calls.find((call) => call.method === "eq")?.args).toEqual(["user_id", user]);
    expect(calls.find((call) => call.method === "not")?.args).toEqual(["ended_at", "is", null]);
    expect(calls.find((call) => call.method === "gte")?.args).toEqual(["performed_on", "2026-09-14"]);
  });

  it("has an empty state with a link, and an error state that is not an empty one", async () => {
    seed({ workout_logs: [{ data: [] }] });
    const empty = weeks(await page());
    expect(text(empty)).toContain("No finished workouts yet");
    expect(empty).not.toContain("data-count");
    expect(empty).toContain('href="/app"');
    seed({ workout_logs: [{ error: { message: "boom" } }] });
    const failed = weeks(await page());
    expect(text(failed)).toContain("We could not load this block");
    expect(text(failed)).not.toContain("No finished workouts yet");
    seed({ workout_logs: [{ data: [{ id: "not an id", performed_on: "2026-11-03" }] }] });
    expect(text(weeks(await page("es")))).toContain("No pudimos cargar este bloque");
  });
});

describe("the maxes section", () => {
  const maxes = (html: string) => region(html, "maxes-title");

  it("lists at most three, the newest first, each a link, with the link to all of them", async () => {
    seed({
      one_rep_maxes: [{ data: [maxRow(1, squat, 100, "2026-10-20"), maxRow(2, bench, 80, "2026-10-25"), maxRow(3, row, 60, "2026-10-30"), maxRow(4, id(10), 50, "2026-09-01")] }, { data: [] }],
      exercises: [{ data: [...exercises, exerciseRow(10, "dead", "Deadlift", "Peso muerto")] }],
    });
    const html = maxes(await page());
    expect(html.match(/<li\b/g)).toHaveLength(3);
    expect(html.match(/<li [^>]*><a href="\/app\/maxes"/g)).toHaveLength(3);
    const body = text(html);
    expect(body).toContain("Barbell row");
    expect(body).toContain("Bench press");
    expect(body).toContain("Back squat");
    expect(body).not.toContain("Deadlift");
    expect(body.indexOf("Barbell row")).toBeLessThan(body.indexOf("Bench press"));
    expect(html).toContain('href="/app/maxes"');
    expect(body).toContain("See all maxes");
    expect(body).toContain("Entered on Oct 30, 2026");
    expect(body).not.toMatch(/record|points/i);
  });

  it("shows the unit of the person and keeps what was typed in its own unit", async () => {
    seed({ profiles: [{ data: profile("lb") }], one_rep_maxes: [{ data: [{ ...maxRow(1, squat, 100, "2026-10-20"), entered_value: null, entered_unit: null }] }, { data: [] }] });
    const lb = text(maxes(await page()));
    expect(lb).toContain("220.5 lb");
    expect(lb).not.toContain("100 kg");
    seed({ one_rep_maxes: [{ data: [{ ...maxRow(1, squat, 45.36, "2026-10-20"), entered_value: 100, entered_unit: "lb" }] }, { data: [] }] });
    expect(text(maxes(await page()))).toContain("100 lb (45.25 kg)");
  });

  it("says it in Spanish", async () => {
    seed();
    const body = text(maxes(await page("es")));
    expect(body).toContain("Máximos (1RM)");
    expect(body).toContain("Sentadilla trasera");
    expect(body).toContain("Ver todos los máximos");
  });

  it("has an empty state with a link to log one, and an error state that is not an empty one", async () => {
    seed({ one_rep_maxes: [{ data: [] }, { data: [] }] });
    const empty = maxes(await page());
    expect(text(empty)).toContain("You have not logged any max yet");
    expect(empty).toContain('href="/app/maxes"');
    expect(text(empty)).toContain("Log a max");
    seed({ one_rep_maxes: [{ error: { message: "boom" } }, { data: [] }] });
    const failed = maxes(await page());
    expect(text(failed)).toContain("We could not load this block");
    expect(text(failed)).not.toContain("You have not logged any max yet");
    seed({ one_rep_maxes: [{ data: [] }, { error: { message: "boom" } }] });
    expect(text(maxes(await page("es")))).toContain("No pudimos cargar este bloque");
  });

  it("names the own person in the queries of the maxes", async () => {
    seed();
    await page();
    const eqs = callsOf("one_rep_maxes").filter((call) => call.method === "eq" && call.args[0] === "user_id");
    expect(eqs).toHaveLength(2);
    for (const call of eqs) expect(call.args[1]).toBe(user);
  });
});

describe("the loads per exercise", () => {
  const loads = (html: string) => region(html, "loads-title");
  const card = (html: string, name: string) => [...loads(html).matchAll(/<li class="[^"]*relative[^"]*">([\s\S]*?)<\/li>/g)].map((match) => match[1]!).find((body) => body.includes(`>${name}</a>`)) ?? "";

  it("draws a card per exercise trained recently, newest first, each a link to its own page", async () => {
    seed();
    const html = await page();
    const names = [...loads(html).matchAll(/<h3[^>]*><a href="([^"]+)"[^>]*>([^<]*)<\/a><\/h3>/g)].map((match) => [match[1], match[2]]);
    expect(names).toEqual([
      [`/app/progress/${bench}`, "Bench press"],
      [`/app/progress/${squat}`, "Back squat"],
    ]);
    // The name is the link and the whole card is its target
    expect(loads(html)).toContain("after:absolute");
  });

  it("shows the last value and its date, the line and the last five sessions as text", async () => {
    seed();
    const html = card(await page(), "Back squat");
    expect(text(html)).toContain("100 kg");
    expect(text(html)).toContain("Nov 1, 2026");
    expect(html).toContain('role="img" aria-label="Load of Back squat in its last sessions"');
    expect([...html.matchAll(/data-day="([^"]+)"/g)].map((match) => match[1])).toEqual(["2026-10-06", "2026-10-13", "2026-10-20", "2026-10-27", "2026-11-01"]);
    expect(text(html)).toContain(`Last 5 sessions: ${list(["80", "82.5", "85", "90", "100"])} kg.`);
    expect(html).not.toContain("fill-tint");
    expect(html).not.toContain("data-yaxis");
  });

  it("gives each chart its own scale and keeps every point inside the box", async () => {
    seed();
    const html = await page();
    const ys = (name: string) => [...card(html, name).matchAll(/d="M[\d.]+ ([\d.]+)h0\.01"/g)].map((match) => Number(match[1]));
    const squatYs = ys("Back squat");
    const benchYs = ys("Bench press");
    expect(squatYs).toHaveLength(5);
    expect(benchYs).toHaveLength(2);
    for (const y of [...squatYs, ...benchYs]) {
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(64);
    }
    // 80 to 100 and 60 to 62.5 are on different scales: the small change of the bench is not drawn as a climb
    expect(Math.abs(benchYs[0]! - benchYs[1]!)).toBeLessThan(Math.abs(squatYs[0]! - squatYs[4]!));
    // Lowest first for an increasing series: the y of the first point is below the last one
    expect(squatYs[0]).toBeGreaterThan(squatYs[4]!);
  });

  it("draws a flat series in the middle and never divides by zero", async () => {
    seed({ set_logs: [{ data: newestFirst([setRow(squat, "2026-10-20", 60), setRow(squat, "2026-11-01", 60)]) }] });
    const html = card(await page(), "Back squat");
    expect([...html.matchAll(/d="M[\d.]+ ([\d.]+)h0\.01"/g)].map((match) => Number(match[1]))).toEqual([32, 32]);
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it("draws no chart for an exercise trained once, only its value, date and text", async () => {
    seed({ set_logs: [{ data: newestFirst([setRow(row, "2026-10-15", 40)]) }] });
    const html = card(await page(), "Barbell row");
    expect(text(html)).toContain("40 kg");
    expect(html).not.toContain("<svg");
    expect(text(html)).toContain("Last session: 40 kg.");
  });

  it("follows the best repetitions or seconds for an exercise with no load", async () => {
    seed({
      set_logs: [{ data: newestFirst([setRow(row, "2026-10-15", null, { measure: "seconds", reps: 30, load_rule: "total" }), setRow(row, "2026-11-01", null, { measure: "seconds", reps: 45, load_rule: "total" })]) }],
    });
    const html = card(await page(), "Barbell row");
    expect(text(html)).toContain("45 s");
    expect(text(html)).toContain(`Last 2 sessions: ${list(["30 s", "45 s"])}.`);
  });

  it("shows pounds for a person who uses them, from the performed sets only", async () => {
    seed({ profiles: [{ data: profile("lb") }], set_logs: [{ data: newestFirst([setRow(squat, "2026-10-20", 90.72, { entered_value: null, entered_unit: null }), setRow(squat, "2026-11-01", 100, { entered_value: null, entered_unit: null })]) }] });
    const html = await page();
    expect(text(card(html, "Back squat"))).toContain("220.5 lb");
    expect(text(card(html, "Back squat"))).toContain(`${list(["200", "220.5"])} lb`);
    expect(text(loads(html))).not.toMatch(/\bkg\b/);
    // The sets are the only thing read for the loads: the prescription is not touched
    expect(mocks.recorded.map((entry) => entry.table)).not.toEqual(expect.arrayContaining(["workout_exercises", "program_weeks", "workouts"]));
  });

  it("shows six cards at most and keeps every exercise in the folded list, each a link", async () => {
    const many = Array.from({ length: 8 }, (_, index) => exerciseRow(20 + index, `ex-${index}`, `Exercise ${index}`, `Ejercicio ${index}`));
    seed({
      exercises: [{ data: many }],
      set_logs: [{ data: newestFirst(many.map((exercise, index) => setRow(exercise.id, `2026-10-${String(10 + index).padStart(2, "0")}`, 50 + index))) }],
    });
    const html = loads(await page());
    expect(html.match(/<h3\b/g)).toHaveLength(6);
    expect(text(html)).toContain("All exercises (8)");
    expect(html.match(/<li class="border-t[^"]*"><a href="\/app\/progress\//g)).toHaveLength(8);
    // Newest first: the sixth card is the sixth most recent
    expect(text(html)).toContain("Exercise 7");
    expect(html.match(/<h3[^>]*><a[^>]*>Exercise 1</g)).toBeNull();
  });

  it("says it in Spanish", async () => {
    seed();
    const html = loads(await page("es"));
    expect(text(html)).toContain("Cargas por ejercicio");
    expect(text(html)).toContain("Sentadilla trasera");
    expect(text(html)).toContain("Últimas 5 sesiones:");
    expect(text(html)).toContain("Todos los ejercicios (2)");
  });

  it("has an empty state with a link to the routines, and an error state that is not an empty one", async () => {
    seed({ set_logs: [{ data: [] }] });
    const empty = loads(await page());
    expect(text(empty)).toContain("No loads yet");
    expect(empty).toContain('href="/app/programs"');
    expect(empty).not.toContain("<h3");
    seed({ set_logs: [{ data: null, error: { message: "boom" } }] });
    const failed = await page();
    expect(text(loads(failed))).toContain("We could not load this block");
    expect(text(loads(failed))).not.toContain("No loads yet");
    // The rest of the page still works: an outage of the sets is not an outage of the weight or the maxes
    expect(text(region(failed, "weight-title"))).toContain("79 kg");
    expect(text(region(failed, "maxes-title"))).toContain("Back squat");
    seed({ exercises: [{ data: null, error: { message: "boom" } }] });
    expect(text(loads(await page("es")))).toContain("No pudimos cargar este bloque");
  });

  it("fails the block alone for a set that does not fit its schema, never a wrong number", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    seed({ set_logs: [{ data: [{ id: "x", exercise_id: squat }] }] });
    const html = await page();
    expect(text(loads(html))).toContain("We could not load this block");
    expect(text(region(html, "maxes-title"))).toContain("Back squat");
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("reads the own completed sets only and traces a failure with the block and the code only", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    seed();
    await page();
    expect(callsOf("set_logs").filter((call) => call.method === "eq").map((call) => call.args)).toEqual(expect.arrayContaining([["workout_logs.user_id", user], ["completed", true]]));
    seed({ set_logs: [{ data: null, error: { code: "42501", message: "secret", details: "100 kg" } }] });
    await page();
    expect(spy.mock.calls).toContainEqual(["block failed", { block: "loads", code: "42501" }]);
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/secret|100 kg/);
    spy.mockRestore();
  });

  it("notes when the history was cut at the limit", async () => {
    const sets = Array.from({ length: 5000 }, (_, index) => setRow(squat, dayBefore(index % 300), 80 + (index % 4)));
    seed({ set_logs: [{ data: newestFirst(sets) }] });
    const html = text(await page());
    expect(html).toContain("Showing the most recent 5000 sets");
    // The note of the cut history keeps the rules of the words too: no record, no points (issue 131)
    expect(html).not.toMatch(/\brecords?\b|\bpoints?\b/i);
    seed({ set_logs: [{ data: newestFirst(sets) }] });
    const spanish = text(await page("es"));
    expect(spanish).toContain("Se muestran las 5000 series más recientes");
    expect(spanish).not.toMatch(/\brécords?\b|\brecords?\b|\bpuntos?\b/i);
  });

  it("reads the later pages of a history that one response cannot hold", async () => {
    const sets = newestFirst(Array.from({ length: 1400 }, (_, index) => setRow(squat, dayBefore(index % 300), 80)));
    seed({ set_logs: [{ data: sets.slice(0, 1000), count: 1400 }, { data: sets.slice(1000) }] });
    const html = text(await page());
    expect(html).not.toContain("Showing the most recent");
    expect(callsOf("set_logs").filter((call) => call.method === "range").map((call) => call.args)).toEqual([[0, 999], [1000, 1999]]);
  });

  it("says how many sets are shown when the pages end before the count", async () => {
    const sets = newestFirst(Array.from({ length: 1000 }, (_, index) => setRow(squat, dayBefore(index % 300), 80)));
    seed({ set_logs: [{ data: sets, count: 1200 }, { data: [] }] });
    expect(text(await page())).toContain("Showing the most recent 1000 sets");
  });

  it("keeps the exercise page note readable with the same words", () => {
    expect(en.Progress.truncated).toBe("Showing the most recent {limit} sets. Older sets are not included, so loads and charts may miss earlier efforts");
    expect(es.Progress.truncated).toContain("las cargas y los gráficos");
    // No text of the Progress tab or of the exercise pages that share its namespace uses the word record
    const strings = (value: unknown): string[] => (typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(strings) : []);
    for (const text_ of strings(en.Progress)) expect(text_).not.toMatch(/\brecords?\b/i);
    for (const text_ of strings(es.Progress)) expect(text_).not.toMatch(/\brécords?\b|\brecords?\b/i);
  });
});

describe("the page without a session", () => {
  it("sends a signed out visitor to log in without reading anything", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    seed();
    await ProgressPage({ params: Promise.resolve({ locale: "en" }), searchParams: Promise.resolve({}) });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
    expect(mocks.recorded).toEqual([]);
  });
});

// Maxes by month and sleep and effort (issue 134, second delivery). Fictitious fixtures only. Today is 2026-11-04.
const monthMax = (n: number, exerciseId: string, kg: number, day: string, extra: Record<string, unknown> = {}) => ({ ...maxRow(n, exerciseId, kg, day), ...extra });
const checkIn = (checked_on: string, sleep_hours: number | null, sleep_quality: number | null, session_effort: number | null) => ({ checked_on, sleep_hours, sleep_quality, session_effort });
const weekDays = [{ checked_on: "2026-11-04" }, { checked_on: "2026-11-03" }];
const monthsRegion = (html: string) => region(html, "max-months-title");
const sleepRegion = (html: string) => region(html, "sleep-title");

describe("maxes by month", () => {
  const history = [monthMax(1, squat, 90, "2026-08-10"), monthMax(2, squat, 95, "2026-09-12"), monthMax(3, squat, 100, "2026-10-20"), monthMax(4, bench, 80, "2026-10-25")];

  it("shows the current max with its date and type as text, and the months written out next to the chart", async () => {
    seed({ one_rep_maxes: [{ data: history }, { data: [] }] });
    const html = await page();
    const section = monthsRegion(html);
    expect(text(section)).toContain("Maxes by month");
    // The newest current max comes first
    expect(text(section.split("<li ")[1]!)).toContain("Bench press");
    const card = section.split("<li ").find((part) => part.includes("Back squat"))!;
    expect(text(card)).toContain("Current max 100 kg Tested, Oct 20, 2026");
    expect(text(card)).toContain("3 months with a max: " + list(["August 2026 90 kg, Tested", "September 2026 95 kg, Tested", "October 2026 100 kg, Tested"]));
    expect(card).toContain('role="img"');
    expect(card).toContain('aria-label="Max of Back squat by month: 3 months, from 90 kg to 100 kg"');
    expect(card.match(/data-day="/g)).toHaveLength(3);
  });

  it("draws no line with a single month and says so, with the value still as text", async () => {
    seed({ one_rep_maxes: [{ data: [monthMax(1, bench, 80, "2026-10-25")] }, { data: [] }] });
    const section = monthsRegion(await page());
    expect(section).not.toContain("role=\"img\"");
    expect(text(section)).toContain("Month with a max: October 2026 80 kg, Tested. Only one of the last 12 months has a max, so no line is drawn.");
  });

  it("respects corrections: a replaced entry is in neither the months nor the current max", async () => {
    const wrong = monthMax(1, squat, 140, "2026-10-12");
    const fixed = monthMax(2, squat, 104, "2026-10-12", { corrects_id: wrong.id, created_at: "2026-10-13T09:00:00Z" });
    seed({ one_rep_maxes: [{ data: [wrong, monthMax(3, squat, 95, "2026-09-12")] }, { data: [fixed] }] });
    const section = text(monthsRegion(await page()));
    expect(section).toContain("104 kg");
    expect(section).not.toContain("140 kg");
    expect(section).toContain("2 months with a max");
  });

  it("writes an estimate as estimated, and a max typed in pounds as typed", async () => {
    const estimated = monthMax(1, squat, 100, "2026-10-12", { source: "estimated", entered_value: null, entered_unit: null });
    const pounds = monthMax(2, bench, 81.65, "2026-10-14", { entered_value: 180, entered_unit: "lb" });
    seed({ profiles: [{ data: profile("lb") }], one_rep_maxes: [{ data: [estimated, pounds] }, { data: [] }] });
    const section = text(monthsRegion(await page()));
    expect(section).toContain("Estimated, Oct 12, 2026");
    expect(section).toContain("October 2026 220.5 lb, Estimated");
    expect(section).toContain("180 lb");
    expect(section).not.toMatch(/\bkg\b/);
  });

  it("is not drawn without maxes, since the maxes block above explains how to log one", async () => {
    seed({ one_rep_maxes: [{ data: [] }, { data: [] }] });
    const html = await page();
    expect(html).not.toContain('id="max-months-title"');
    expect(text(region(html, "maxes-title"))).toContain("You have not logged any max yet");
  });

  it("fails on its own with a retry link that keeps both periods, and shows no value", async () => {
    seed({ one_rep_maxes: [{ error: { message: "boom" } }, { data: [] }] });
    const html = await page("en", { period: "1y", sleep: "6m" });
    const section = monthsRegion(html);
    expect(text(section)).toContain("We could not load this block");
    expect(section).toContain('href="/app/progress?period=1y&amp;sleep=6m"');
    expect(section).not.toContain("kg");
  });

  it("shows no value when the profile cannot be read, since the unit is unknown", async () => {
    seed({ profiles: [{ data: { weight_unit: "stone" } }], one_rep_maxes: [{ data: history }, { data: [] }] });
    const section = monthsRegion(await page());
    expect(text(section)).toContain("We could not load this block");
    expect(section).not.toMatch(/kg|lb/);
  });

  it("is in Spanish, with the type of each max, and never says record or points", async () => {
    const estimated = monthMax(1, squat, 100, "2026-10-12", { source: "estimated", entered_value: null, entered_unit: null });
    const data = [monthMax(2, squat, 95, "2026-09-12"), estimated];
    seed({ one_rep_maxes: [{ data }, { data: [] }] });
    const html = monthsRegion(await page("es"));
    const section = text(html);
    expect(section).toContain("Máximos por mes");
    expect(section).toContain("Máximo actual 100 kg Estimado, 12 oct 2026");
    expect(section).toContain("septiembre de 2026 95 kg, Probado");
    expect(section).not.toMatch(/\brécords?\b|\bpuntos?\b/i);
    expect(html).not.toMatch(/neutral-|\sstyle=/);
  });

  it("reads no new table for it: the maxes are the ones the page already reads, of the own person", async () => {
    seed();
    await page();
    const maxes = mocks.recorded.filter((entry) => entry.table === "one_rep_maxes");
    expect(maxes).toHaveLength(2);
    for (const entry of maxes) expect(entry.calls).toContainEqual({ method: "eq", args: ["user_id", user] });
  });
});

describe("sleep and effort", () => {
  const rows = [checkIn("2026-11-03", 7.5, 4, 6), checkIn("2026-10-30", 6, 3, 8), checkIn("2026-10-20", 8, 5, 5), checkIn("2026-10-10", 7, null, null)];
  const withSleep = (data: unknown[]) => ({ daily_check_ins: [{ data: weekDays }, { data }] });

  it("draws one line for hours and one for effort, each with a name, the latest value and the same values as text", async () => {
    seed(withSleep(rows));
    const html = await page();
    const section = sleepRegion(html);
    expect(section.match(/role="img"/g)).toHaveLength(2);
    expect(section).toContain('aria-label="Hours slept over the last 3 months: 4 entries, from 6 h to 8 h"');
    expect(section).toContain('aria-label="Effort of the session over the last 3 months: 3 entries, from 5 of 10 to 8 of 10"');
    const body = text(section);
    expect(body).toContain("Hours slept 7.5 h Nov 3, 2026");
    expect(body).toContain("Effort of the session 6 of 10 Nov 3, 2026");
    expect(body).toContain("4 entries in the last 3 months, from 6 h to 8 h");
    // The table has every value, newest first, with the missing ones named
    expect(body).toContain("Nov 3 7.5 h 4 of 5 6 of 10 Oct 30 6 h 3 of 5 8 of 10 Oct 20 8 h 5 of 5 5 of 10 Oct 10 7 h Not logged Not logged");
    expect(section).toContain("<table");
    expect(section).toContain('<th scope="col"');
  });

  it("draws nothing with fewer than two entries, not even a value", async () => {
    for (const data of [[], [checkIn("2026-11-03", 7.5, 4, 6)], [checkIn("2026-11-03", null, null, null), checkIn("2026-11-02", null, null, null)]]) {
      seed(withSleep(data));
      const section = sleepRegion(await page());
      expect(section).not.toContain('role="img"');
      expect(section).not.toContain("<table");
      expect(text(section)).not.toMatch(/7\.5|\d h\b/);
      expect(text(section)).toContain("Not enough check-ins yet");
    }
  });

  it("names a metric that has fewer than two values instead of drawing it", async () => {
    seed(withSleep([checkIn("2026-11-03", 7, 4, null), checkIn("2026-11-01", 6.5, null, 7)]));
    const section = sleepRegion(await page());
    expect(section.match(/role="img"/g)).toHaveLength(1);
    expect(text(section)).toContain("Fewer than two entries of effort of the session in the last 3 months, so no line is drawn.");
    expect(text(section)).not.toContain("Effort of the session 7 of 10");
  });

  it("reads only the own rows of the chosen period, without the notes", async () => {
    seed(withSleep(rows));
    await page("en", { sleep: "1y" });
    const calls = mocks.recorded.filter((entry) => entry.table === "daily_check_ins")[1]!.calls;
    expect(calls).toContainEqual({ method: "eq", args: ["user_id", user] });
    expect(calls).toContainEqual({ method: "gte", args: ["checked_on", "2025-11-05"] });
    expect(calls).toContainEqual({ method: "lte", args: ["checked_on", "2026-11-04"] });
    const select = calls.find((call) => call.method === "select")!.args[0] as string;
    expect(select).not.toContain("notes");
    expect(select).not.toContain("*");
  });

  it("accepts only the four periods and falls back to three months", async () => {
    for (const sleep of ["6m", "1m", "1y"]) {
      seed(withSleep(rows));
      expect(sleepRegion(await page("en", { sleep }))).toMatch(new RegExp(`href="[^"]*sleep=${sleep}#sleep"[^>]*aria-current="page"`));
    }
    for (const sleep of ["2y", "<script>", ["1m", "1y"], ""]) {
      seed(withSleep(rows));
      mocks.recorded.length = 0;
      const section = sleepRegion(await page("en", { sleep }));
      expect(section).toMatch(/href="[^"]*sleep=3m#sleep"[^>]*aria-current="page"/);
      expect(mocks.recorded.filter((entry) => entry.table === "daily_check_ins")[1]!.calls).toContainEqual({ method: "gte", args: ["checked_on", "2026-08-07"] });
    }
  });

  it("has a period selector of plain links that keeps the period of the weight, and the weight selector keeps this one", async () => {
    seed(withSleep(rows));
    const html = await page("en", { period: "1y", sleep: "6m" });
    const section = sleepRegion(html);
    expect(section).toContain('aria-label="Period of sleep and effort"');
    expect(section).toContain('href="/app/progress?period=1y&amp;sleep=1m#sleep"');
    expect(section).toContain('href="/app/progress?period=1y&amp;sleep=1y#sleep"');
    const weight = region(html, "weight-title");
    expect(weight).toContain('href="/app/progress?period=1m&amp;sleep=6m"');
    expect(weight).toContain('href="/app/progress?period=3m&amp;sleep=6m"');
    // With the default sleep period the links of the weight are as they always were
    seed(withSleep(rows));
    expect(region(await page(), "weight-title")).toContain('href="/app/progress?period=1m"');
  });

  it("has targets of 44 px: every link of the selector is min-h-11", async () => {
    seed(withSleep(rows));
    const links = sleepRegion(await page()).match(/<a [^>]*sleep=[^>]*>/g)!;
    expect(links).toHaveLength(4);
    for (const link of links) expect(link).toContain("min-h-11");
  });

  it("fails on its own with a retry link and shows no value", async () => {
    seed({ daily_check_ins: [{ data: weekDays }, { error: { code: "42501", message: "secret 7.5 h" } }] });
    const section = sleepRegion(await page("en", { period: "6m" }));
    expect(text(section)).toContain("We could not load this block");
    expect(section).toContain('href="/app/progress?period=6m"');
    expect(section).not.toContain(`role="img"`);
    expect(section).not.toMatch(/7\.5/);
  });

  it("is not drawn and not read when the profile cannot be read (the day of the person is unknown)", async () => {
    seed({ profiles: [{ data: { weight_unit: "stone" } }], ...withSleep(rows) });
    const html = await page();
    expect(html).not.toContain('id="sleep-title"');
    expect(callsOf("daily_check_ins").filter((call) => call.method === "gte")).toEqual([]);
  });

  it("does not depend on the preference to hide the weight, and the weight stays unread", async () => {
    seed({ profiles: [{ data: profile("kg", true) }], ...withSleep(rows) });
    const html = await page();
    expect(sleepRegion(html)).toContain("<svg");
    expect(html).not.toContain('id="weight-title"');
    expect(callsOf("body_metrics")).toEqual([]);
  });

  it("does not judge: no good or bad, no goal, no medical wording, no points or records, in both languages", async () => {
    const banned = /\b(?:good|bad|poor|healthy|unhealthy|insomnia|deficit|debt|recovery|goal|target|best|worst|records?|points?|score|average|normal)\b|\b(?:bueno|buena|malo|mala|saludable|insomnio|déficit|deuda|recuperación|meta|objetivo|mejor|peor|récords?|puntos?|puntaje|promedio)\b/i;
    for (const locale of ["en", "es"]) {
      seed(withSleep(rows));
      expect(text(sleepRegion(await page(locale)))).not.toMatch(banned);
    }
    const strings = (value: unknown): string[] => (typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(strings) : []);
    for (const value of strings(en.Progress.sleep)) expect(value).not.toMatch(banned);
    for (const value of strings(es.Progress.sleep)) expect(value).not.toMatch(banned);
  });

  it("is in Spanish with the same values, and uses no style attribute and no legacy classes", async () => {
    seed(withSleep(rows));
    const html = sleepRegion(await page("es"));
    expect(text(html)).toContain("Sueño y esfuerzo");
    expect(text(html)).toContain("Horas de sueño 7,5 h");
    expect(text(html)).toContain("Esfuerzo de la sesión 6 de 10");
    expect(html).toContain('aria-label="Horas de sueño en los últimos 3 meses: 4 registros, de 6 h a 8 h"');
    expect(html).not.toMatch(/\sstyle=|neutral-|\b(?:animate|transition)-/);
    expect(html).not.toContain("<button");
  });

  it("keeps the keys of both languages in sync", () => {
    const keys = (value: unknown, prefix = ""): string[] => (value && typeof value === "object" ? Object.entries(value).flatMap(([key, child]) => keys(child, `${prefix}${key}.`)) : [prefix]);
    expect(keys(es.Progress.sleep).sort()).toEqual(keys(en.Progress.sleep).sort());
    expect(keys(es.Progress.maxMonths).sort()).toEqual(keys(en.Progress.maxMonths).sort());
  });
});

describe("review follow ups", () => {
  const checkInRow = (checked_on: string, sleep_hours: number) => ({ checked_on, sleep_hours, sleep_quality: 3, session_effort: 5 });

  it("says only the most recent exercises are shown when there are more than six, and not otherwise", async () => {
    const many = Array.from({ length: 7 }, (_, index) => ({ ...maxRow(50 + index, id(300 + index), 100, `2026-10-${String(10 + index).padStart(2, "0")}`) }));
    const names = many.map((row, index) => exerciseRow(300 + index, `lift-${index}`, `Lift ${index}`, `Ejercicio ${index}`));
    seed({ one_rep_maxes: [{ data: many }, { data: [] }], exercises: [{ data: names }] });
    const section = monthsRegion(await page());
    expect(text(section)).toContain("Showing the 6 exercises with the most recent max. The others are on the maxes screen.");
    expect(section.match(/<h3\b/g)).toHaveLength(6);
    seed({ one_rep_maxes: [{ data: many.slice(0, 6) }, { data: [] }], exercises: [{ data: names }] });
    expect(text(monthsRegion(await page()))).not.toContain("Showing the 6 exercises");
    seed({ one_rep_maxes: [{ data: many }, { data: [] }], exercises: [{ data: names }] });
    expect(text(monthsRegion(await page("es")))).toContain("Se muestran los 6 ejercicios con el máximo más reciente");
  });

  it("does not take the current max from a future dated row", async () => {
    seed({ one_rep_maxes: [{ data: [monthMax(1, squat, 100, "2026-10-01"), monthMax(2, squat, 150, "2026-12-01")] }, { data: [] }] });
    const section = text(monthsRegion(await page()));
    expect(section).toContain("Current max 100 kg");
    expect(section).not.toContain("150 kg");
  });

  it("writes the sleep table dates short, with the year only for another year", async () => {
    seed({ daily_check_ins: [{ data: weekDays }, { data: [checkInRow("2026-11-03", 7), checkInRow("2025-12-20", 6)] }] });
    const section = text(sleepRegion(await page("en", { sleep: "1y" })));
    expect(section).toContain("Nov 3 7 h 3 of 5 5 of 10 Dec 20, 2025 6 h");
  });

  it("names the link to the check-in for what it is, in both languages", () => {
    expect(en.Progress.sleep).toHaveProperty("checkInLink");
    expect(es.Progress.sleep).toHaveProperty("checkInLink");
    expect(en.Progress.sleep).not.toHaveProperty("emptyLink");
  });

  it("with the weight hidden has no weight section, selector, period link, reminder or weight value anywhere on the page", async () => {
    seed({ profiles: [{ data: profile("kg", true) }], body_metrics: [{ data: weights(["2026-10-27", 71.3]) }, { data: weights(["2026-10-27", 71.3]) }] });
    const html = await page("en", { period: "1y" });
    expect(html).not.toContain('id="weight-title"');
    expect(html).not.toContain("Period of the chart");
    expect(html).not.toMatch(/href="[^"]*[?&]period=/);
    expect(html).not.toMatch(/Latest weight|Hide my weight|Log your weight|\/app\/account#settings/);
    expect(html).not.toMatch(/71\.3/);
    expect(callsOf("body_metrics")).toEqual([]);
  });
});
