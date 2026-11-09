import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../../messages/en.json";
import es from "../../../../../messages/es.json";

// Progress gets the weight and the maxes that left the Today tab (issue 132). The weight is a value and a date with the
// neutral 90 day chart and the same values as a table, and is not read and not drawn when the person hides it (ADR 0017).
// Each block fails on its own. Progress reads: there is no filled button.

type Result = { data?: unknown; error?: unknown };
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
      for (const method of ["select", "eq", "neq", "gte", "lte", "not", "is", "in", "order", "limit", "maybeSingle"]) {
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

function seed(over: Record<string, Result[]> = {}) {
  mocks.results.clear();
  const trend = weights(["2026-09-10", 82], ["2026-10-10", 80.1], ["2026-11-03", 79]);
  for (const [table, list] of Object.entries({
    profiles: [{ data: profile() }],
    set_logs: [{ data: [{ exercise_id: squat, workout_logs: { performed_on: "2026-11-01" } }] }],
    exercises: [{ data: exercises }],
    // The latest weight, then the last 90 days
    body_metrics: [{ data: [trend[2]!] }, { data: trend }],
    // The maxes, then their corrections
    one_rep_maxes: [{ data: [maxRow(1, squat, 100, "2026-10-20"), maxRow(2, bench, 80, "2026-10-25")] }, { data: [] }],
    ...over,
  })) {
    mocks.results.set(table, list);
  }
}

const page = async (locale = "en") => {
  mocks.locale = locale;
  const element = await ProgressPage({ params: Promise.resolve({ locale }) });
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
  it("has one main, one h1 and an h2 for the weight, the maxes and the exercises, in that order", async () => {
    seed();
    const html = await page();
    expect(html.match(/<main\b/g)).toHaveLength(1);
    expect(html).toMatch(/<main id="main-content" tabindex="-1"/);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect([...html.matchAll(/<h2 id="([^"]+)"/g)].map((match) => match[1])).toEqual(["weight-title", "maxes-title", "exercises-title"]);
    for (const heading of ["weight-title", "maxes-title", "exercises-title"]) expect(html).toContain(`<section aria-labelledby="${heading}"`);
  });

  it("has no filled button: Progress reads", async () => {
    seed({ body_metrics: [{ data: [] }, { data: [] }], one_rep_maxes: [{ data: [] }, { data: [] }] });
    const html = await page();
    expect(html).not.toMatch(/\bbg-(?:accent|primary)\b/);
  });

  it("keeps the list of exercises and its link back", async () => {
    seed();
    const html = await page();
    expect(text(region(html, "exercises-title"))).toContain("Back squat");
    expect(html).toContain(`href="/app/progress/${squat}"`);
    expect(html).toContain('href="/app"');
  });
});

describe("the weight section", () => {
  const weight = (html: string) => region(html, "weight-title");

  it("shows the latest value with its date, the neutral chart and the same values as a table", async () => {
    seed();
    const html = weight(await page());
    expect(text(html)).toContain("Latest weight");
    expect(text(html)).toContain("79 kg");
    expect(text(html)).toContain("Nov 3, 2026, yesterday");
    const svg = html.match(/<svg\b[^>]*role="img"[^>]*>/)?.[0] ?? "";
    expect(svg).toContain('aria-label="Weight over the last 90 days: 3 records, from 79 kg to 82 kg"');
    expect(html.match(/<circle\b/g)).toHaveLength(3);
    expect(html).toContain("stroke-royal");
    expect(text(html)).toContain("Last 90 days, 3 records, from 79 kg to 82 kg");
    const table = [...html.matchAll(/<tr[^>]*><td[^>]*>([^<]*)<\/td><td[^>]*>([^<]*)<\/td><\/tr>/g)].map((match) => [match[1], match[2]]);
    expect(table).toEqual([
      ["Sep 10, 2026", "82 kg"],
      ["Oct 10, 2026", "80 kg"],
      ["Nov 3, 2026", "79 kg"],
    ]);
    expect(table).toHaveLength(html.match(/<circle\b/g)!.length);
    expect(html).toContain('href="/app/check-in"');
    // No goal line and no area: the only line element is the baseline and the path is not filled
    expect(html.match(/<line\b/g)).toHaveLength(1);
    expect(html).toMatch(/<path[^>]*fill="none"/);
  });

  it("says it in Spanish and shows pounds for a person who uses them", async () => {
    seed();
    const spanish = text(weight(await page("es")));
    expect(spanish).toContain("Últimos 90 días, 3 registros, de 79 kg a 82 kg");
    expect(spanish).toContain("Peso más reciente");
    seed({ profiles: [{ data: profile("lb") }] });
    expect(text(weight(await page()))).toContain("Latest weight 174 lb");
  });

  it("is a value and a date with no arrow, no change, no goal and no colour of judgment", async () => {
    seed();
    const html = weight(await page());
    expect(html).not.toMatch(/[↑↓▲▼↗↘+%]/);
    expect(text(html)).not.toMatch(/\b(arrow|since|change|goal|target|lost|gained|better|worse|up|down)\b/i);
    expect(html).not.toMatch(/\b(?:text|bg|fill|stroke|border)-(?:red|green|amber|yellow|emerald|rose|orange|lime|teal|danger|success)/);
    for (const cls of (html.match(/class="[^"]*"/g) ?? []).join(" ").match(/\b(?:stroke|fill)-[a-z0-9/-]+/g) ?? []) expect(cls).toMatch(/^(stroke|fill)-(royal|gray\/40)$/);
    seed();
    expect(text(weight(await page("es")))).not.toMatch(/\b(flecha|desde|cambio|meta|objetivo|bajaste|subiste|mejor|peor)\b/i);
  });

  it("draws no chart with one weight, only the value and its date", async () => {
    const one = weights(["2026-11-03", 79]);
    seed({ body_metrics: [{ data: one }, { data: one }] });
    const html = weight(await page());
    expect(text(html)).toContain("79 kg");
    expect(html).not.toContain('role="img"');
    expect(html).not.toContain("<details");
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
    expect(weight(html)).toContain('href="/app/progress"');
    expect(text(region(html, "maxes-title"))).toContain("Back squat");
    seed({ body_metrics: [{ data: [] }, { error: { message: "boom" } }] });
    expect(text(weight(await page("es")))).toContain("No pudimos cargar este bloque");
  });

  it("reads the own weights newest first, and the last 90 days ending today in the day of the person", async () => {
    seed({ profiles: [{ data: { ...profile(), timezone: "Pacific/Auckland" } }] });
    await page();
    const lists = mocks.recorded.filter((entry) => entry.table === "body_metrics").map((entry) => entry.calls);
    expect(lists).toHaveLength(2);
    for (const list of lists) expect(list.find((call) => call.method === "eq")?.args).toEqual(["user_id", user]);
    const trend = lists.find((list) => list.some((call) => call.method === "gte"))!;
    // 12:00 UTC on the 4th is the 5th in Auckland, and 90 days ending there start on 2026-08-08
    expect(trend.find((call) => call.method === "gte")?.args).toEqual(["measured_on", "2026-08-08"]);
    expect(trend.find((call) => call.method === "lte")?.args).toEqual(["measured_on", "2026-11-05"]);
    for (const list of lists) {
      expect(list.filter((call) => call.method === "order").map((call) => call.args)).toEqual([
        ["measured_on", { ascending: false }],
        ["id", { ascending: false }],
      ]);
    }
  });
});

describe("a person who hides their weight (ADR 0017)", () => {
  const weights71 = [{ data: weights(["2026-10-27", 71.3]) }, { data: weights(["2026-10-01", 69.4], ["2026-10-27", 71.3]) }];

  it("draws no weight section, no number and no chart, and does not read the weights, in both languages", async () => {
    for (const locale of ["en", "es"]) {
      seed({ profiles: [{ data: profile("kg", true) }], body_metrics: weights71 });
      const html = await page(locale);
      expect(html).not.toContain('id="weight-title"');
      expect(html).not.toMatch(/71[.,]3|69[.,]4|157[.,]2/);
      expect(html).not.toContain('role="img"');
      expect(html).not.toContain("<table");
      expect(callsOf("body_metrics")).toEqual([]);
      mocks.recorded.length = 0;
    }
  });

  it("keeps the maxes and the exercises", async () => {
    seed({ profiles: [{ data: profile("kg", true) }] });
    const html = await page();
    expect(html).toContain('id="maxes-title"');
    expect(html).toContain('id="exercises-title"');
  });

  it("fails closed when the profile cannot be read as a profile", async () => {
    for (const bad of [{ data: { weight_unit: "stone" } }, { error: { message: "boom" } }]) {
      seed({ profiles: [bad], body_metrics: weights71 });
      const html = await page();
      expect(html).not.toContain('id="weight-title"');
      expect(html).not.toMatch(/71[.,]3|69[.,]4/);
      expect(callsOf("body_metrics")).toEqual([]);
      // The unit is unknown, so the maxes say they could not load instead of showing kilograms
      expect(text(region(html, "maxes-title"))).toContain("We could not load this block");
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

  it("uses the palette tokens and none of the legacy neutral classes", async () => {
    seed();
    expect(await page()).not.toMatch(/neutral-/);
  });
});

describe("the maxes section", () => {
  const maxes = (html: string) => region(html, "maxes-title");

  it("lists at most three, the newest first, with the link to all of them", async () => {
    seed({
      one_rep_maxes: [{ data: [maxRow(1, squat, 100, "2026-10-20"), maxRow(2, bench, 80, "2026-10-25"), maxRow(3, row, 60, "2026-10-30"), maxRow(4, id(10), 50, "2026-09-01")] }, { data: [] }],
      exercises: [{ data: [...exercises, exerciseRow(10, "dead", "Deadlift", "Peso muerto")] }],
    });
    const html = maxes(await page());
    expect(html.match(/<li\b/g)).toHaveLength(3);
    const body = text(html);
    expect(body).toContain("Barbell row");
    expect(body).toContain("Bench press");
    expect(body).toContain("Back squat");
    expect(body).not.toContain("Deadlift");
    expect(body.indexOf("Barbell row")).toBeLessThan(body.indexOf("Bench press"));
    expect(html).toContain('href="/app/maxes"');
    expect(body).toContain("See all maxes");
    expect(body).toContain("Entered on Oct 30, 2026");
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

describe("the page still stops when the list of exercises cannot be read", () => {
  it("never shows an empty history for an outage", async () => {
    seed({ set_logs: [{ data: null, error: { message: "boom" } }] });
    await expect(page()).rejects.toThrow("progress unavailable");
  });

  it("has no style attribute", async () => {
    seed();
    expect(await page()).not.toMatch(/\sstyle=/);
  });
});
