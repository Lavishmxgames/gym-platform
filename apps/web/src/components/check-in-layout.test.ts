import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import { checkInWeek } from "@/lib/check-in-week";

vi.mock("@/app/actions/check-in", () => ({ saveCheckInAction: async () => ({}), saveWeeklyWeightAction: async () => ({}) }));
vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

import { CheckInForm } from "./check-in-form";
import { CheckInWeek } from "./check-in-week";
import { WeeklyWeightForm } from "./weekly-weight-form";

// The redesigned layout of the check-in (issue 135): five blocks, a save bar that sticks above the bottom navigation on a phone
// and sits at the end on a desktop, a 7 day strip told by icon and word, and one filled button on the whole screen.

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

const form = (locale: "en" | "es" = "en") => render(createElement(CheckInForm, { defaults: null, notesMax: 500, checkedOn: "2026-11-04", dayLabel: "Wednesday", isToday: true, timeZone: "UTC", timeZoneFallback: false }), locale);
const weight = (props: Partial<Parameters<typeof WeeklyWeightForm>[0]> = {}, locale: "en" | "es" = "en") => render(createElement(WeeklyWeightForm, { unit: "kg", reminderDue: false, lastWeight: null, ...props }), locale);
const filled = (html: string) => [...html.matchAll(/<(?:a|button)\b[^>]*\bbg-(?:accent|primary)\b[^>]*>/g)].length;
const plain = (html: string) => html.replace(/<[^>]*>/g, "").replace(/<!--\s*-->/g, "").replace(/\s+/g, " ");

describe("the five blocks of the check-in", () => {
  for (const [locale, titles] of [
    ["en", ["Sleep", "How you feel", "Discomfort", "Notes"]],
    ["es", ["Sueño", "Cómo te sientes", "Molestias", "Notas"]],
  ] as const) {
    it(`has a region named by its title for sleep, how you feel, discomfort and notes, in order (${locale})`, () => {
      const html = form(locale);
      let last = -1;
      for (const [index, id] of ["sleep", "feel", "discomfort", "notes"].entries()) {
        expect(html).toMatch(new RegExp(`<section aria-labelledby="${id}-title"`));
        const heading = html.match(new RegExp(`<h2 id="${id}-title"[^>]*>([^<]*)</h2>`));
        expect(heading?.[1]).toBe(titles[index]);
        const at = html.indexOf(`id="${id}-title"`);
        expect(at).toBeGreaterThan(last);
        last = at;
      }
    });
  }

  it("keeps the answers in the right block: hours and quality in sleep, effort and stomach in how you feel", () => {
    const html = form();
    const block = (id: string) => html.match(new RegExp(`<section aria-labelledby="${id}-title"[\\s\\S]*?</section>`))?.[0] ?? "";
    expect(block("sleep")).toContain('id="sleepHours"');
    expect(block("sleep")).toContain('id="sleepQuality"');
    expect(block("feel")).toContain('id="sessionEffort"');
    expect(block("feel")).toContain('id="digestiveTolerance"');
    expect(block("notes")).toContain('id="notes"');
  });

  it("keeps the discomfort grid: every zone with its own legend, one column under 360 px, two and then three", () => {
    const html = form();
    const discomfort = html.match(/<section aria-labelledby="discomfort-title"[\s\S]*?<\/section>/)?.[0] ?? "";
    expect(discomfort).toContain('class="grid grid-cols-1 gap-4 min-[360px]:grid-cols-2 lg:grid-cols-3"');
    expect(discomfort).not.toContain("<select");
    // 11 zones, each its own radio group with 11 options (None and 1 to 10)
    expect(discomfort.match(/<fieldset id="discomfort_/g)).toHaveLength(11);
    expect(discomfort.match(/<input\b[^>]*type="radio"/g)).toHaveLength(121);
    // The group is named by the title of the block and described by its help
    expect(discomfort).toMatch(/<fieldset[^>]*aria-labelledby="discomfort-title"[^>]*aria-describedby="discomfort-help"/);
    expect(discomfort.match(/<legend\b/g)).toHaveLength(11);
  });

  it("keeps the focus target of a failed save and the heading of the day", () => {
    expect(form()).toContain('id="checkedOn-heading"');
    expect(form()).toContain('id="discomfort_neck"');
  });
});

describe("the save bar", () => {
  it("is the last block of the form and the only submit, a filled primary button of 56 px", () => {
    const html = form();
    const bar = html.match(/<div data-save-bar[^>]*>[\s\S]*<\/div>/)?.[0] ?? "";
    expect(bar).toBeTruthy();
    expect(html.indexOf("data-save-bar")).toBeGreaterThan(html.lastIndexOf("</section>"));
    expect(bar.match(/<button\b/g)).toHaveLength(1);
    expect(bar).toMatch(/<button[^>]*type="submit"[^>]*class="[^"]*\bbg-primary\b[^"]*\bh-14\b/);
    expect(filled(html)).toBe(1);
  });

  it("takes its position from one rule of the stylesheet: sticky above the navigation on a tall phone or tablet, static otherwise", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const tag = form().match(/<div data-save-bar[^>]*>/)?.[0] ?? "";
    // No position, no hardcoded colour and no z index in the markup: the stylesheet decides, so a short viewport can turn it off
    expect(tag).not.toMatch(/\bsticky\b|\bstatic\b|\bfixed\b|rgba?\(|#[0-9a-f]{3,6}/);
    const css = readFileSync(join(import.meta.dirname, "../app/globals.css"), "utf8");
    const media = (query: string) => css.match(new RegExp("@media " + query.replace(/[().]/g, "\\$&") + " \\{([\\s\\S]*?)\\n\\}\\n"))?.[1] ?? "";
    const phone = media("(max-width: 1023.98px)");
    const sticky = media("(max-width: 1023.98px) and (min-height: 32.01rem) and (min-width: 20rem)");
    expect(phone).toBeTruthy();
    expect(sticky).toBeTruthy();
    // Sticky only on a phone or tablet that is tall enough and not extremely narrow: the bottom navigation is about 4.3 rem tall plus the
    // safe area, the bar sits at 4.5 rem, over the fields and under the navigation (z 30)
    expect(sticky).toMatch(/\[data-save-bar\]\s*\{\s*position: sticky;\s*bottom: calc\(4\.5rem \+ env\(safe-area-inset-bottom\)\);\s*z-index: 20;/);
    expect(css).not.toMatch(/position: sticky[^}]*\}[\s\S]*@media \(min-width: 1024px\)/);
    // One variable for the room to keep clear: none on a desktop, the navigation below 1024 px, the navigation and the bar while it sticks.
    // It feeds the scroll padding of the page and the scroll margin of the strong notice, and no other number does
    expect(css).toMatch(/:root \{\s*--save-bar-space: 0px;/);
    expect(phone).toMatch(/--save-bar-space: 5rem/);
    expect(sticky).toMatch(/--save-bar-space: 11\.5rem/);
    expect(phone).toMatch(/html:has\(\[data-save-bar\]\)\s*\{\s*scroll-padding-bottom: var\(--save-bar-space\)/);
    expect(phone).toMatch(/\[data-clear-of-bar\]\s*\{\s*scroll-margin-bottom: var\(--save-bar-space\)/);
    expect(css).not.toMatch(/scroll-(?:padding|margin)-bottom:\s*\d/);
    expect(css).toContain("about 4.3 rem tall");
    expect(css).not.toContain("5.5 rem of navigation");
  });

  it("holds the live status, so the saved word and the errors are next to the button and never hidden", () => {
    const html = form();
    const bar = html.match(/<div data-save-bar[^>]*>[\s\S]*<\/div>/)?.[0] ?? "";
    expect(bar).toMatch(/<div[^>]*tabindex="-1"[^>]*role="status"/);
    // The status is in the markup before there is a message to read, and it is not hidden when it is empty
    expect(bar).not.toMatch(/empty:hidden|\bhidden\b/);
  });

  it("leaves room under the form for the shell navigation", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    expect(readFileSync(join(import.meta.dirname, "shell-column.tsx"), "utf8")).toContain("pb-24");
  });
});

describe("accessibility scan of the markup", () => {
  for (const locale of ["en", "es"] as const) {
    it(`every referenced id exists, every control has a label, every button is 44 px or more, no empty heading (${locale})`, () => {
      const html = form(locale) + render(createElement(CheckInWeek, { days: checkInWeek("2026-11-04", ["2026-11-04"], locale), chosen: "2026-11-04" }), locale) + weight({ reminderDue: true }, locale);
      const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]));
      for (const match of html.matchAll(/aria-(?:describedby|labelledby)="([^"]+)"/g)) {
        for (const id of match[1]!.split(" ")) expect(ids.has(id), `${id} is referenced but missing`).toBe(true);
      }
      for (const tag of html.match(/<(?:input|select|textarea)\b[^>]*>/g) ?? []) {
        if (/type="hidden"/.test(tag)) continue;
        const id = tag.match(/\sid="([^"]+)"/)?.[1];
        expect(id, tag).toBeTruthy();
        expect(html, tag).toContain(`for="${id}"`);
      }
      for (const tag of html.match(/<button\b[^>]*>/g) ?? []) expect(tag, tag).toMatch(/\bmin-h-11\b|\bh-14\b/);
      for (const heading of html.match(/<h2\b[^>]*>[\s\S]*?<\/h2>/g) ?? []) expect(plain(heading).trim(), heading).not.toBe("");
      // No text below 14 px and no fixed small width
      expect(html).not.toMatch(/\btext-xs\b|\btext-\[1[0-3]px\]/);
    });
  }
});

describe("the weight block", () => {
  it("is a titled block with an outline save button, so the screen has one filled button", () => {
    const html = weight();
    expect(html).toMatch(/<section aria-labelledby="weight-title"/);
    expect(html).toContain("border-royal");
    expect(filled(html)).toBe(0);
    expect(filled(form() + weight())).toBe(1);
  });

  it("is collapsed and optional when the weight is hidden, with no weight title, no reminder and no outline of a nag", () => {
    for (const [locale, summary] of [["en", "Log my weight (optional)"], ["es", "Anotar mi peso (opcional)"]] as const) {
      const html = weight({ optional: true, reminderDue: true, lastWeight: { text: "72.5 kg", day: "Nov 2, 2026" } }, locale);
      expect(html).toMatch(/<details[^>]*>\s*<summary/);
      expect(html).not.toMatch(/<details[^>]*\sopen/);
      expect(html).toContain(summary);
      expect(html).not.toContain("weight-title");
      expect(html).not.toContain("72.5");
      expect(html).not.toContain('role="note"');
      expect(filled(html)).toBe(0);
    }
  });

  it("says under the weight that it is saved on its own, apart from the check-in, in both languages", () => {
    expect(plain(weight())).toContain("The weight is saved on its own, apart from the check-in");
    expect(plain(weight({}, "es"))).toContain("El peso se guarda por separado, sin el check-in");
  });

  it("shows the weight like before when it is not hidden: title, reminder and last weight", () => {
    const html = weight({ reminderDue: true, lastWeight: { text: "72.5 kg", day: "Nov 2, 2026" } });
    expect(html).toContain("Weekly weight");
    expect(html).toContain('role="note"');
    expect(html).toContain("Last weight: 72.5 kg on Nov 2, 2026");
  });

  it("shows a calm error with a retry link when the weight could not be read, and still has the form", () => {
    for (const [locale, message, retry] of [["en", "The weight cannot be loaded right now", "Try again"], ["es", "No se puede cargar el peso ahora", "Intentar de nuevo"]] as const) {
      const html = weight({ readFailed: { href: "/app/check-in" } }, locale);
      expect(plain(html)).toContain(message);
      expect(plain(html)).toContain(retry);
      expect(html).toMatch(/<a href="\/app\/check-in"/);
      expect(html).not.toContain('role="note"');
      expect(html).not.toContain("Last weight");
      expect(html).toMatch(/<form[^>]*method="post"/);
    }
  });

  it("does not show the read error for a person who hides the weight", () => {
    expect(plain(weight({ optional: true, readFailed: { href: "/app/check-in" } }))).not.toContain("cannot be loaded");
  });
});

describe("the strip of the last 7 days", () => {
  const days = (done: string[], today = "2026-11-04") => checkInWeek(today, done, "en");

  it("lists the seven days that end today, oldest first, across a month change", () => {
    expect(days([]).map((entry) => entry.day)).toEqual(["2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04"]);
    expect(days([]).map((entry) => entry.number)).toEqual([29, 30, 31, 1, 2, 3, 4]);
  });

  it("names the weekday of each day in the language of the person", () => {
    expect(checkInWeek("2026-11-04", [], "es").map((entry) => entry.narrow)).toEqual(["J", "V", "S", "D", "L", "M", "X"]);
    expect(checkInWeek("2026-11-04", [], "en").map((entry) => entry.name).at(-1)).toBe("Wednesday");
  });

  it("tells done, no entry and today with an icon and a word, never colour alone (en)", () => {
    const html = render(createElement(CheckInWeek, { days: days(["2026-11-01", "2026-11-04"]), chosen: "2026-11-04" }));
    const cells = html.match(/<li[^>]*>[\s\S]*?<\/li>/g) ?? [];
    expect(cells).toHaveLength(7);
    for (const cell of cells) {
      expect(cell).toContain("<svg");
      expect(cell).toContain('aria-hidden="true"');
      expect(cell).toMatch(/<span class="sr-only">/);
    }
    expect(plain(cells[0]!)).toContain("Thursday 29, no entry");
    expect(plain(cells[3]!)).toContain("Sunday 1, done");
    expect(plain(cells[6]!)).toContain("Wednesday 4, today, done");
    // Three different shapes: a check, a circle with a bar, and for today a navy fill
    expect(cells[3]).toContain("M3 8.5l3.2 3L13 4.5");
    expect(cells[0]).toContain("M5.5 8h5");
    expect(cells[6]).toContain("bg-navy");
    // The chosen day is the one marked as the current page
    expect(cells[6]).toContain('aria-current="page"');
    expect(html).toContain("2 of 7 days with a check-in");
    expect(plain(html)).toContain("Done, no entry, or today");
  });

  it("tells a pending today with a clock and the words today, pending (es)", () => {
    const html = render(createElement(CheckInWeek, { days: checkInWeek("2026-11-04", [], "es"), chosen: "2026-11-04" }), "es");
    const cells = html.match(/<li[^>]*>[\s\S]*?<\/li>/g) ?? [];
    expect(plain(cells[6]!)).toContain("miércoles 4, hoy, pendiente");
    expect(cells[6]).toContain("M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5v3.4l2 1.2");
    expect(plain(cells[0]!)).toContain("jueves 29, sin registro");
    expect(html).toContain("0 de 7 días con check-in");
    expect(plain(html)).toContain("Hecho, sin registro, o hoy");
  });

  it("links each day to the form of that day, 44 px or more, with the day and the state as the name (issue 165)", () => {
    const html = render(createElement(CheckInWeek, { days: days(["2026-11-01"]), chosen: "2026-11-02" }));
    const cells = html.match(/<li[^>]*>[\s\S]*?<\/li>/g) ?? [];
    expect(cells).toHaveLength(7);
    const hrefs = cells.map((cell) => cell.match(/<a href="([^"]+)"/)?.[1]);
    expect(hrefs).toEqual(["2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04"].map((day) => `/app/check-in?day=${day}`));
    for (const cell of cells) {
      const link = cell.match(/<a\b[^>]*>/)?.[0] ?? "";
      expect(link).toMatch(/\bmin-h-19\b/);
      expect(link).toMatch(/\bmin-w-11\b/);
      expect(link).toContain("no-underline");
      // The name is inside the link: the day and the state, in words
      expect(plain(cell)).toMatch(/\w+ \d+, (?:done|no entry|today, (?:done|pending))/);
    }
    // Only the chosen day is the current page, and it is not necessarily today
    expect(html.match(/aria-current/g)).toHaveLength(1);
    expect(cells[4]).toContain('aria-current="page"');
    expect(cells[6]).not.toContain("aria-current");
    // The states of the other days do not change: the same icons and the same fill as before
    expect(cells[3]).toContain("M3 8.5l3.2 3L13 4.5");
    expect(cells[6]).toContain("bg-navy");
    expect(plain(cells[6]!)).toContain("Wednesday 4, today, pending");
    expect(plain(html)).toContain("Tap a day to open it in the form");
  });

  it("does not prefetch the seven links, which are seven renders of one private page", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    expect(readFileSync(join(import.meta.dirname, "check-in-week.tsx"), "utf8")).toContain("prefetch={false}");
  });

  it("shows no day as current when the form is for a day outside the strip", () => {
    expect(render(createElement(CheckInWeek, { days: days([]), chosen: "2026-10-20" }))).not.toContain("aria-current");
  });

  it("keeps seven columns from 360 px and wraps in four below, so a target stays 44 px wide", () => {
    const html = render(createElement(CheckInWeek, { days: days([]), chosen: "2026-11-04" }));
    expect(html).toMatch(/<ol[^>]*class="[^"]*\bgrid-cols-4\b[^"]*min-\[360px\]:grid-cols-7/);
  });

  it("has no red, no green and no score: only the tokens of the page anatomy", () => {
    const html = render(createElement(CheckInWeek, { days: days(["2026-11-04"]), chosen: "2026-11-04" }));
    expect(html).not.toMatch(/text-(?:danger|success|red|green)|bg-(?:danger|success|red|green)/);
  });
});

describe("the texts exist in both languages", () => {
  it("has every new key in es and en", () => {
    const keys = (value: unknown, prefix = ""): string[] =>
      typeof value === "object" && value !== null ? Object.entries(value).flatMap(([key, inner]) => keys(inner, `${prefix}${key}.`)) : [prefix];
    expect(keys(es.CheckIn).sort()).toEqual(keys(en.CheckIn).sort());
    for (const messages of [es, en]) {
      for (const key of ["title", "sections", "status", "week", "retry", "weightError", "dayPickerOpen"] as const) expect(messages.CheckIn[key]).toBeTruthy();
      // The eyebrow is gone (the title is the name of the tab) and the weight has no section title key: its own block has its title
      expect((messages.CheckIn as Record<string, unknown>).eyebrow).toBeUndefined();
      expect((messages.CheckIn.sections as Record<string, unknown>).weight).toBeUndefined();
    }
  });
});
