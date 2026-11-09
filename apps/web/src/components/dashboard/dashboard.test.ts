import { NextIntlClientProvider } from "next-intl";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));
vi.mock("@/app/actions/workouts", () => ({ startPlannedWorkoutAction: () => undefined }));

import { CheckInCard } from "./check-in-card";
import { KeyDataCard } from "./key-data-card";
import { MaxesCard } from "./maxes-card";
import { MiniLineChart } from "./mini-line-chart";
import { ProgressCard } from "./progress-card";
import { StatusPill } from "./status-pill";
import { TodayCard } from "./today-card";
import { WeekCard } from "./week-card";

const render = (element: ReactElement, locale: "en" | "es" = "en") =>
  renderToString(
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

const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

describe("empty states of every section, in both languages", () => {
  for (const locale of ["en", "es"] as const) {
    it(`gives each section a heading and a next step (${locale})`, () => {
      const today = render(createElement(TodayCard, { model: { program: null, week: { kind: "none" }, workouts: [] } }), locale);
      expect(today).toMatch(/<h2 id="today-title"/);
      expect(today).toContain('href="/app/programs"');
      const maxes = render(createElement(MaxesCard, { items: [] }), locale);
      expect(maxes).toMatch(/<h2 id="maxes-title"/);
      expect(maxes).toContain('href="/app/maxes"');
      const progress = render(createElement(ProgressCard, { model: null }), locale);
      expect(progress).toMatch(/<h2 id="progress-title"/);
      expect(progress).toContain('href="/app/log"');
      const week = render(createElement(WeekCard, { model: { hasProgram: false, days: [] } }), locale);
      expect(week).toMatch(/<h2 id="week-title"/);
      expect(week).toContain('href="/app/programs"');
      const checkIn = render(createElement(CheckInCard, { model: { done: false, weight: { due: true, last: null } } }), locale);
      expect(checkIn).toMatch(/<h2 id="checkin-title"/);
      expect(checkIn).toMatch(/<h2 id="weight-title"/);
      expect(checkIn).toContain('href="/app/check-in"');
    });
  }

  for (const locale of ["en", "es"] as const) {
    it(`gives the key data a name and a next step for each empty tile (${locale})`, () => {
      const html = render(createElement(KeyDataCard, { model: { hideWeight: false, weight: null, workout: { last: null, openId: null }, checkIns: { count: 0, total: 7 } } }), locale);
      expect(html).toMatch(/<section aria-labelledby="keydata-title"/);
      expect(html.match(/<h2 /g)).toHaveLength(1);
      expect(html.match(/<dt /g)).toHaveLength(3);
      for (const href of ["/app/check-in", "/app/programs"]) expect(html).toContain(`href="${href}"`);
      expect(html).not.toContain("<svg");
    });
  }

  for (const locale of ["en", "es"] as const) {
    it(`draws no weight tile and no weight card when the person hides their weight (${locale})`, () => {
      const key = render(createElement(KeyDataCard, { model: { hideWeight: true, weight: null, workout: { last: null, openId: null }, checkIns: { count: 0, total: 7 } } }), locale);
      expect(key.match(/<dt /g)).toHaveLength(2);
      expect(key).toContain("md:grid-cols-2");
      expect(key).not.toContain("<svg");
      expect(key).not.toMatch(/Weight|Peso/);
      const card = render(createElement(CheckInCard, { model: { done: false, weight: null } }), locale);
      expect(card).toMatch(/<h2 id="checkin-title"/);
      expect(card).not.toMatch(/weight-title/);
    });
  }

  it("says what is missing when the program has no weeks, has ended or the day is a rest day", () => {
    const base = { program: { id: "p", name: "Base" }, workouts: [] };
    expect(plain(render(createElement(TodayCard, { model: { ...base, week: { kind: "none" } } })))).toContain("no weeks yet");
    expect(plain(render(createElement(TodayCard, { model: { ...base, week: { kind: "ended" } } })))).toContain("gone through all its weeks");
    const rest = render(createElement(TodayCard, { model: { ...base, week: { kind: "week", week: 1, position: 1, total: 2, fromStart: true } } }));
    expect(plain(rest)).toContain("Today is a rest day");
    expect(rest).toContain('href="/app/programs/p"');
  });
});

describe("StatusPill", () => {
  it("carries an icon and a word for each state, never colour alone", () => {
    for (const state of ["done", "pending"] as const) {
      for (const tone of ["dark", "tint", "light"] as const) {
        const html = render(createElement(StatusPill, { state, tone, children: "Word" }));
        expect(html).toContain('aria-hidden="true"');
        expect(plain(html)).toContain("Word");
      }
    }
    // The two states also differ in shape: a dashed outline for pending
    expect(render(createElement(StatusPill, { state: "pending", tone: "light", children: "x" }))).toContain("border-dashed");
    expect(render(createElement(StatusPill, { state: "done", tone: "light", children: "x" }))).not.toContain("border-dashed");
  });
});

describe("MiniLineChart", () => {
  const points = [
    { day: "2026-10-26", value: 82.5 },
    { day: "2026-10-30", value: 85 },
    { day: "2026-11-04", value: 90 },
  ];

  it("is one image with an accessible name, a line and a dot per value", () => {
    const html = render(createElement(MiniLineChart, { points, label: "Name of the chart" }));
    expect(html).toMatch(/<svg[^>]*role="img"[^>]*aria-label="Name of the chart"/);
    expect(html.match(/<circle\b/g)).toHaveLength(3);
    expect(html.match(/<path\b/g)).toHaveLength(1);
    expect(html).not.toMatch(/\sstyle=/);
  });

  it("draws a single dot without a line, and nothing without values", () => {
    const one = render(createElement(MiniLineChart, { points: [points[0]!], label: "x" }));
    expect(one.match(/<circle\b/g)).toHaveLength(1);
    expect(one).not.toContain("<path");
    expect(render(createElement(MiniLineChart, { points: [], label: "x" }))).toBe("");
  });
});

describe("sources of the dashboard", () => {
  const root = join(import.meta.dirname, "..", "..");
  const files = [
    ...readdirSync(import.meta.dirname).filter((name) => /\.tsx?$/.test(name) && !name.endsWith(".test.ts")).map((name) => join(import.meta.dirname, name)),
    join(root, "app", "[locale]", "app", "page.tsx"),
    join(root, "app", "[locale]", "app", "layout.tsx"),
    join(root, "components", "app-shell.tsx"),
    join(root, "components", "app-nav.tsx"),
    join(root, "lib", "dashboard-data.ts"),
  ];

  it("reads the files it is checking", () => {
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) expect(readFileSync(file, "utf8").length).toBeGreaterThan(0);
  });

  it("has no style attribute, the CSP allows none", () => {
    for (const file of files) expect(readFileSync(file, "utf8"), file).not.toMatch(/\bstyle=/);
  });

  it("hard codes no number with a unit and none of the example values of the design", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      expect(source, file).not.toMatch(/\b\d+([.,]\d+)?\s?(kg|lb|reps?|series)\b/i);
      expect(source, file).not.toMatch(/Sentadilla|Press de banca|Remo con barra|Fuerza A|Chuy|87,5|Squat|Bench/);
    }
  });

  it("keeps the service key and the console out of the dashboard", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/service[_-]?role|SERVICE_ROLE|console\./);
      expect(source, file).not.toMatch(/\.rpc\(/);
      // Server components, apart from the navigation, which reads the path
      if (!file.endsWith("app-nav.tsx")) expect(source, file).not.toContain("use client");
    }
  });

  it("gives every form an action or a method", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const form of source.matchAll(/<form\b[^>]*>/g)) expect(form[0], file).toMatch(/\saction=|\smethod=/);
    }
  });
});

describe("messages of the dashboard and the shell", () => {
  const keys = (tree: Record<string, unknown>, prefix = ""): string[] =>
    Object.entries(tree).flatMap(([key, value]) => (typeof value === "string" ? [`${prefix}${key}`] : keys(value as Record<string, unknown>, `${prefix}${key}.`)));

  it("have the same keys in Spanish and English", () => {
    for (const namespace of ["Dashboard", "AppShell"] as const) {
      expect(keys(es[namespace]).sort()).toEqual(keys(en[namespace]).sort());
      expect(keys(en[namespace]).length).toBeGreaterThan(5);
    }
  });

  it("use no dash as punctuation and no exclamation mark", () => {
    const values = (tree: Record<string, unknown>): string[] => Object.values(tree).flatMap((value) => (typeof value === "string" ? [value] : values(value as Record<string, unknown>)));
    for (const text of [...values(es.Dashboard), ...values(en.Dashboard), ...values(es.AppShell), ...values(en.AppShell)]) {
      expect(text).not.toMatch(/ [-–—] |!|¡/);
    }
  });
});
