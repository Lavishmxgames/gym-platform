import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

vi.mock("@/i18n/navigation", () => ({ Link: "a", usePathname: () => "/app/nutrition/menus" }));
vi.mock("@/app/actions/nutrition-menus", () => ({ activateMenuAction: async () => ({}), finishMenuAction: async () => ({}), removeMenuAction: async () => ({}), copyMenuLineToLogAction: async () => ({}) }));

import type { MenuOfTheDay } from "@/lib/nutrition-menus";
import { CopyToLogButton } from "./copy-to-log";
import { MenuActions } from "./menu-actions";
import { MenuList } from "./menu-list";
import { MenuLines, type MenuDayView } from "./menu-lines";
import { MenuOfTheDayBlock } from "./menu-of-the-day";
import { TodayMenuBlock } from "./today-menu";

// The menus screens drawn on the server the way the pages do it, with fictitious fixtures and real message keys: accessibility (labels, live regions,
// 44 px targets, one filled button, no inline style) and the ADR 0029 rules (no bar, no total, no remaining, no comparison, hidden numbers absent)

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const wrap = (locale: "es" | "en", node: ReactElement) =>
  renderToString(createElement(NextIntlClientProvider, { locale, messages: locale === "en" ? en : es, timeZone: "UTC", onError: (error: Error) => { throw error; }, children: node }));

const line = (n: number, over: Record<string, unknown> = {}) => ({ id: id(n), weekday: null, meal: "lunch" as const, position: n, name: `Line ${n}`, entered_value: 100, entered_unit: "g" as const, grams: 100, ...over });
const READY: MenuOfTheDay = { state: "ready", planId: id(1), name: "Autumn week", groups: [{ meal: "breakfast", lines: [line(1, { meal: "breakfast", name: "Rolled oats", kcal: 190 })] }, { meal: "lunch", lines: [line(2, { name: "Fish", kcal: 200 }), line(3, { name: "Rice", entered_value: 1.5, entered_unit: "oz", grams: 42.52 })] }] };

const days: MenuDayView[] = [
  { weekday: null, meals: [{ meal: "lunch", lines: [{ id: id(4), name: "Rice", enteredValue: 200, enteredUnit: "g", portionLabel: null, grams: 200, ml: null, notes: "With salt", kcal: 260 }] }] },
  { weekday: 6, meals: [{ meal: "lunch", lines: [{ id: id(5), name: "Fish", enteredValue: 150, enteredUnit: "g", portionLabel: null, grams: 150, ml: null, notes: null }] }] },
];

describe("MenuList", () => {
  it.each(["en", "es"] as const)("names every state with an icon and a word, and links to the menu with an accessible name, in %s", (locale) => {
    const copy = locale === "en" ? en : es;
    const html = wrap(locale, createElement(MenuList, { menus: [
      { id: id(1), name: "Autumn week", status: "active", startsOn: "2026-11-02", endsOn: null },
      { id: id(2), name: "Next draft", status: "draft", startsOn: null, endsOn: null },
      { id: id(3), name: "Summer block", status: "finished", startsOn: "2026-07-01", endsOn: "2026-08-31" },
    ] }));
    for (const status of ["draft", "active", "finished"] as const) expect(html).toContain(copy.Nutrition.menus.status[status]);
    expect(html).toContain("<svg");
    expect(html).toContain(`aria-label="${copy.Nutrition.menus.listLabel}"`);
    expect(html).toContain(`aria-label="${copy.Nutrition.menus.openAria.replace("{name}", "Autumn week")}"`);
    expect(html).toContain("min-h-11");
  });
});

describe("MenuLines", () => {
  it("lists the every day lines first and then the weekday, names each list, and shows the rule only when both kinds exist", () => {
    const html = wrap("en", createElement(MenuLines, { days }));
    expect(html.indexOf("Every day")).toBeLessThan(html.indexOf("Saturday"));
    expect(html).toContain(en.Nutrition.menus.weekdayRule);
    expect(html).toContain('aria-label="Lines of Saturday, Lunch"');
    expect(html).toContain("260 kcal");
    expect(html).toContain("With salt");
    expect(wrap("en", createElement(MenuLines, { days: [days[0]!] }))).not.toContain(en.Nutrition.menus.weekdayRule);
    expect(wrap("en", createElement(MenuLines, { days: [] }))).toContain(en.Nutrition.menus.noLines);
  });

  it("draws a line without a hidden value because it never arrived", () => {
    const html = wrap("en", createElement(MenuLines, { days: [days[1]!] }));
    expect(html).not.toMatch(/kcal|Protein|Carbs|Fat/);
  });
});

describe("MenuActions", () => {
  const base = { planId: id(1), startsOn: null, today: "2026-11-15", min: "2026-11-01", max: "2027-02-13", otherActiveName: null, hasLines: true };

  it("a draft has a labelled date field with the window, today by default, a live region, and ONE filled button", () => {
    const html = wrap("en", createElement(MenuActions, { ...base, status: "draft" }));
    expect(html).toMatch(/<label[^>]*><span[^>]*>Start date<\/span><input[^>]*type="date"/);
    expect(html).toContain('value="2026-11-15"');
    expect(html).toContain('min="2026-11-01"');
    expect(html).toContain('max="2027-02-13"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain(en.Nutrition.menus.activation.activate);
    expect((html.match(/bg-primary/g) ?? []).length).toBe(1);
    // Removing is a text link first, and the date field is described by its help
    expect(html).toContain(en.Nutrition.menus.activation.remove);
    expect(html).toMatch(/aria-describedby="[^"]+-help"/);
  });

  it("says first which menu it finishes, and the button says it too", () => {
    const html = wrap("en", createElement(MenuActions, { ...base, status: "draft", otherActiveName: "Autumn week" }));
    expect(html).toContain("Activating this menu finishes Autumn week.");
    expect(html).toContain("Activate and finish Autumn week");
    expect(html).toContain('role="note"');
  });

  it("says that the previous menu ends at once when the start date is later than today (reviewer decision 5)", () => {
    for (const locale of ["en", "es"] as const) {
      const sentence = (locale === "en" ? en : es).Nutrition.menus.activation.replacesFuture;
      // A menu that already has a future start date opens on it
      const future = wrap(locale, createElement(MenuActions, { ...base, status: "draft", otherActiveName: "Autumn week", startsOn: "2026-11-20" }));
      expect(future, locale).toContain(sentence);
      expect(future, locale).toMatch(/aria-describedby="[^"]+-help [^"]+-future"/);
      // Today, or no other menu to finish: nothing to add
      const today = wrap(locale, createElement(MenuActions, { ...base, status: "draft", otherActiveName: "Autumn week" }));
      expect(today, locale).not.toContain(sentence);
      const alone = wrap(locale, createElement(MenuActions, { ...base, status: "draft", startsOn: "2026-11-20" }));
      expect(alone, locale).not.toContain(sentence);
    }
  });

  it("an empty draft cannot be activated: the button waits and a sentence says why", () => {
    const html = wrap("en", createElement(MenuActions, { ...base, status: "draft", hasLines: false }));
    expect(html).toContain(en.Nutrition.menus.activation.emptyHelp);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Activate menu/);
  });

  it("an active menu moves the date or finishes, both outlined, and has no filled button", () => {
    const html = wrap("es", createElement(MenuActions, { ...base, status: "active", startsOn: "2026-11-10", otherActiveName: "Otro" }));
    expect(html).toContain(es.Nutrition.menus.activation.changeStart);
    expect(html).toContain(es.Nutrition.menus.activation.finish);
    expect(html).toContain(es.Nutrition.menus.activation.startedOn.replace("{date}", "martes, 10 de noviembre de 2026"));
    expect(html).not.toContain("bg-primary");
    // The note about the other menu belongs to a draft only
    expect(html).not.toContain("role=\"note\"");
  });

  it("a finished menu offers only to remove", () => {
    const html = wrap("en", createElement(MenuActions, { ...base, status: "finished" }));
    expect(html).not.toContain('type="date"');
    expect(html).not.toContain(en.Nutrition.menus.activation.finish);
    expect(html).toContain(en.Nutrition.menus.activation.remove);
  });

  it("the targets of every control are at least 44 px", () => {
    const html = wrap("en", createElement(MenuActions, { ...base, status: "active", startsOn: "2026-11-15" }));
    expect(html).toContain("min-h-11");
    expect(html).not.toMatch(/\sstyle=/);
  });
});

describe("MenuOfTheDayBlock", () => {
  it("is a region named by its title, a list per meal with a name, and a copy button with a full accessible name per line", () => {
    const html = wrap("en", createElement(MenuOfTheDayBlock, { menu: READY, day: "2026-11-15", visible: { kcal: true, macros: true } }));
    expect(html).toContain('aria-labelledby="menu-day-title"');
    expect(html).toContain(`id="menu-day-title"`);
    expect(html).toContain('aria-label="Lines of Lunch in the menu"');
    expect(html).toContain('aria-label="Copy Fish to the log"');
    expect(html).toContain('name="lineId"');
    expect(html).toContain('name="day" value="2026-11-15"');
    expect(html).toContain("1.5 oz");
    expect(html).not.toMatch(/\sstyle=/);
  });

  it("shows the values only when they are visible", () => {
    const shown = wrap("en", createElement(MenuOfTheDayBlock, { menu: READY, day: "2026-11-15", visible: { kcal: true, macros: false } }));
    expect(shown).toContain("190 kcal");
    const hidden = wrap("en", createElement(MenuOfTheDayBlock, { menu: READY, day: "2026-11-15", visible: { kcal: false, macros: false } }));
    expect(hidden).not.toMatch(/190|200 kcal|kcal/);
    expect(hidden).toContain("Fish");
  });

  it("has no total, no count, no bar, no remaining and no comparison", () => {
    const html = wrap("en", createElement(MenuOfTheDayBlock, { menu: READY, day: "2026-11-15", visible: { kcal: true, macros: true } }));
    expect(html).not.toMatch(/role="progressbar"|<progress|<meter|%|remaining|left to eat|total|sum of|goal|target/i);
  });

  it("draws nothing for none, and a words only state for later, empty and error", () => {
    expect(wrap("en", createElement(MenuOfTheDayBlock, { menu: { state: "none" }, day: "2026-11-15", visible: { kcal: true, macros: true } }))).toBe("");
    const later = wrap("en", createElement(MenuOfTheDayBlock, { menu: { state: "later", name: "Autumn week", startsOn: "2026-11-20" }, day: "2026-11-15", visible: { kcal: true, macros: true } }));
    expect(later).toContain("Your menu starts on");
    expect(later).not.toContain("Copy to the log");
    const empty = wrap("en", createElement(MenuOfTheDayBlock, { menu: { state: "ready", planId: id(1), name: "Autumn week", groups: [] }, day: "2026-11-15", visible: { kcal: true, macros: true } }));
    expect(empty).toContain(en.Nutrition.menuDay.empty);
    const error = wrap("en", createElement(MenuOfTheDayBlock, { menu: { state: "error" }, day: "2026-11-15", visible: { kcal: true, macros: true } }));
    expect(error).toContain(en.Nutrition.menuDay.error);
    expect(error).toContain('role="status"');
    expect(error).toContain("/app/nutrition/log?day=2026-11-15");
  });

  it("has no filled button, so the add button of the log stays the one of the screen", () => {
    const html = wrap("en", createElement(MenuOfTheDayBlock, { menu: READY, day: "2026-11-15", visible: { kcal: true, macros: true } }));
    expect(html).not.toContain("bg-primary");
  });
});

describe("CopyToLogButton", () => {
  it("posts the line and the day by hand once React hydrates: the form is a POST and the button waits until then", () => {
    const html = wrap("en", createElement(CopyToLogButton, { lineId: id(2), day: "2026-11-15", name: "Fish" }));
    expect(html).toContain('method="post"');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Copy to the log/);
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("min-h-11");
  });
});

describe("TodayMenuBlock", () => {
  it("lists plain lines under their meals with a link to the log, and nothing else", () => {
    const html = wrap("en", createElement(TodayMenuBlock, { menu: READY, day: "2026-11-15" }));
    expect(html).toContain(en.Nutrition.today.title);
    expect(html).toContain(en.Nutrition.today.openLog);
    expect(html).toContain("/app/nutrition/log?day=2026-11-15");
    expect(html).toContain('aria-labelledby="today-menu-title"');
    expect(html).not.toMatch(/button|role="progressbar"|%|remaining|left to eat|total|goal|target/i);
  });

  it("is absent for none and says what happened for later, empty and error", () => {
    expect(wrap("en", createElement(TodayMenuBlock, { menu: { state: "none" }, day: "2026-11-15" }))).toBe("");
    expect(wrap("es", createElement(TodayMenuBlock, { menu: { state: "later", name: "Semana", startsOn: "2026-11-20" }, day: "2026-11-15" }))).toContain("Tu menú empieza el");
    expect(wrap("es", createElement(TodayMenuBlock, { menu: { state: "error" }, day: "2026-11-15" }))).toContain(es.Nutrition.menuDay.error);
  });
});
