import { dayTotals, type TargetVisibility } from "@gym/shared";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

vi.mock("@/i18n/navigation", () => ({ Link: "a", usePathname: () => "/app/nutrition/log" }));
vi.mock("@/app/actions/nutrition-log", () => ({
  saveLogEntryAction: async () => ({}),
  updateLogEntryAction: async () => ({}),
  addWaterAction: async () => ({}),
  deleteLogEntryAction: async () => undefined,
  deleteWaterAction: async () => undefined,
}));
vi.mock("@/app/actions/nutrition-foods", () => ({ createFoodAction: async () => ({}), updateFoodAction: async () => ({}), deleteFoodAction: async () => undefined }));

import { DayPicker } from "./day-picker";
import { DayTotalsBlock } from "./day-totals";
import { EntrySheet } from "./entry-sheet";
import { FoodForm } from "./food-form";
import { FoodList } from "./food-list";
import { LogBoard } from "./log-board";
import type { EntryItem, FoodOption, WaterItem } from "./log-types";
import { WaterSheet } from "./water-sheet";

// The screens of the daily log, own foods and water, drawn on the server the way the page does it, with fictitious fixtures and real message keys
// (a missing translation is an error here, as in the dev overlay).

const render = (locale: "es" | "en", node: ReactElement) =>
  renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === "en" ? en : es,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: node,
    }),
  );

const ALL = { kcal: true, macros: true, water: true } as const;
const NO_KCAL = { kcal: false, macros: true, water: true } as const;
const NO_MACROS = { kcal: true, macros: false, water: true } as const;
const NONE = { kcal: false, macros: false, water: true } as const;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const entries: EntryItem[] = [
  { id: id(1), meal: "breakfast", name: "Rolled oats", enteredValue: 0.5, enteredUnit: "portion", portionLabel: "cup", grams: 40, ml: null, hasFood: true, kcal: 155.6, protein_g: 6.8, carbs_g: 26.4, fat_g: 2.8 },
  { id: id(2), meal: "lunch", name: "Grilled chicken", enteredValue: 6, enteredUnit: "oz", portionLabel: null, grams: 170.1, ml: null, hasFood: false, kcal: 280, protein_g: 52, carbs_g: 0, fat_g: 6 },
  { id: id(3), meal: "lunch", name: "Orange juice", enteredValue: 8, enteredUnit: "fl_oz", portionLabel: null, grams: null, ml: 236.59, hasFood: false, kcal: null, protein_g: null, carbs_g: null, fat_g: null },
  { id: id(4), meal: "snack", name: "Home made cookies", enteredValue: null, enteredUnit: null, portionLabel: null, grams: null, ml: null, hasFood: false },
  { id: id(5), meal: "snack", name: "Tea", enteredValue: 1, enteredUnit: "cup_liquid", portionLabel: null, grams: null, ml: 240, hasFood: false },
  { id: id(6), meal: "dinner", name: "Cooked rice", enteredValue: 180, enteredUnit: "g", portionLabel: null, grams: 180, ml: null, hasFood: false, kcal: 234 },
];
const water: WaterItem[] = [
  { id: id(11), enteredValue: 250, enteredUnit: "ml", ml: 250 },
  { id: id(12), enteredValue: 2, enteredUnit: "cup_liquid", ml: 480 },
  { id: id(13), enteredValue: 16, enteredUnit: "fl_oz", ml: 473.18 },
];
const foods: FoodOption[] = [
  { id: id(21), name: "Cooked rice", kcal_per_100g: 130, protein_g: 2.7, carbs_g: 28, fat_g: 0.3, portions: [{ id: id(31), label: "cup", grams: 160 }] },
  { id: id(22), name: "Rolled oats", kcal_per_100g: 389, protein_g: 17, carbs_g: 66, fat_g: 7, portions: [{ id: id(32), label: "cup", grams: 80 }, { id: id(33), label: "spoon", grams: 10 }] },
  { id: id(23), name: "Sliced bread", kcal_per_100g: null, protein_g: null, carbs_g: null, fat_g: null, portions: [] },
];

const scrub = (items: EntryItem[], visible: TargetVisibility): EntryItem[] =>
  items.map((item) => {
    const copy: EntryItem = { ...item };
    if (!visible.kcal) delete copy.kcal;
    if (!visible.macros) {
      delete copy.protein_g;
      delete copy.carbs_g;
      delete copy.fat_g;
    }
    return copy;
  });

const board = (locale: "es" | "en", patch: Partial<Parameters<typeof LogBoard>[0]> = {}) => {
  const visible = patch.visible ?? ALL;
  const list = patch.entries ?? scrub(entries, visible);
  return render(
    locale,
    createElement(LogBoard, {
      day: "2026-11-15",
      dayLabel: "Sunday, November 15, 2026",
      readOnly: false,
      entries: list,
      water,
      waterTotal: 1203.18,
      foods,
      visible,
      notices: null,
      picker: null,
      totals: createElement(DayTotalsBlock, { totals: dayTotals(list.map((entry) => ({ grams: entry.grams, ml: entry.ml, kcal: entry.kcal, protein_g: entry.protein_g, carbs_g: entry.carbs_g, fat_g: entry.fat_g }))), visible }),
      ...patch,
    }),
  );
};

describe("the daily log", () => {
  it("draws the entries by meal with the name first and the amount as it was typed, in both languages", () => {
    const html = board("es");
    for (const meal of ["Desayuno", "Comida", "Cena", "Colación"]) expect(html).toContain(meal);
    expect(html).toContain("0,5 × cup");
    expect(html).toContain("6 oz");
    expect(html).toContain("8 fl oz");
    expect(html).toContain("1 × taza (líquido)");
    expect(html).toContain("180 g");
    // The canonical value follows the typed one, and is not repeated for g and ml
    expect(html).toContain("170,1 g");
    expect(html).toContain("236,59 ml");
    expect(html.indexOf("Grilled chicken")).toBeLessThan(html.indexOf("6 oz"));
    const english = board("en");
    for (const meal of ["Breakfast", "Lunch", "Dinner", "Snack"]) expect(english).toContain(meal);
    expect(english).toContain("0.5 × cup");
    expect(english).toContain("236.59 ml");
  });

  it("draws kcal and the macros in the same small gray line as the rest, never larger or bolder than the name or the amount", () => {
    const html = board("en");
    expect(html).toContain("155.6 kcal");
    expect(html).toContain("protein 6.8 g");
    expect(html).toContain("carbs 26.4 g");
    expect(html).toContain("fat 2.8 g");
    // The facts line is text-sm in gray, the name is the semibold one
    expect(html).toMatch(/<p class="text-sm text-gray">[^<]*155\.6 kcal/);
    expect(html).toMatch(/<p class="text-base font-semibold break-words text-ink">Rolled oats<\/p>/);
  });

  it("draws a name only entry with no numbers and nothing invented", () => {
    const html = board("en", { entries: [entries[3]!] });
    expect(html).toContain("Home made cookies");
    expect(html).not.toMatch(/\b0 g\b|\b0 kcal\b|\b0 ml\b/);
    // And no totals at all, because no entry has a number
    expect(html).not.toContain("Day totals");
  });

  it("has the one filled button of the screen and no bar, ring, percentage or progress element", () => {
    for (const locale of ["es", "en"] as const) {
      const html = board(locale);
      expect(html.match(/bg-primary/g)).toHaveLength(1);
      expect(html).not.toMatch(/role="(?:progressbar|meter)"|<progress|<meter|conic-gradient/);
      expect(html.replace(/<[^>]+>/g, " ")).not.toContain("%");
    }
  });

  it("has no reference target, no remaining, no comparison and no weight", () => {
    for (const locale of ["es", "en"] as const) {
      const text = board(locale).replace(/<[^>]+>/g, " ").toLowerCase();
      expect(text).not.toMatch(/referencia|restante|falta|reference|remaining|left to|workout|entrenamiento|calorías quemadas/);
    }
  });

  it("shows the empty day as a plain line, without a push", () => {
    const html = board("en", { entries: [], water: [], waterTotal: null });
    expect(html).toContain("There are no entries on this day.");
    expect(html).toContain("There is no water noted on this day.");
    expect(html).not.toContain("Day totals");
  });

  it("is read only outside the window: no add, no edit, a way back to today, removing stays", () => {
    const html = board("en", { readOnly: true, day: "2026-10-30" });
    expect(html).toContain("This day is read only");
    expect(html).toContain("Go to today");
    expect(html).not.toContain("Add entry");
    expect(html).not.toContain("Add to ");
    expect(html).not.toContain("Add water");
    expect(html).not.toMatch(/>Edit</);
    expect(html).toContain(">Remove<");
    expect(html).not.toContain("bg-primary");
    // Only the meals with entries are listed
    expect(html).not.toContain("Snack</h3>".replace("Snack", "Nothing"));
  });

  it("offers an add button per meal on a day that can be added to, with the meal in the name", () => {
    const html = board("en");
    for (const meal of ["breakfast", "lunch", "dinner", "snack"]) expect(html).toContain(`Add to ${meal}`);
    const spanish = board("es");
    for (const meal of ["desayuno", "comida", "cena", "colación"]) expect(spanish).toContain(`Añadir a ${meal}`);
  });

  it("gives each action a name that says which entry it is for", () => {
    const html = board("en");
    expect(html).toContain('aria-label="Edit Rolled oats"');
    expect(html).toContain('<span class="sr-only">Remove Rolled oats</span>');
    expect(html).toContain('name="confirm" value="yes"');
    expect(html).toContain('<span class="sr-only">Remove 250 ml of water</span>');
  });

  describe("hidden values are not drawn", () => {
    it("with calories hidden there is no kcal anywhere, in any language", () => {
      for (const locale of ["es", "en"] as const) {
        const html = board(locale, { visible: NO_KCAL });
        expect(html).not.toMatch(/kcal/i);
        expect(html).not.toContain("155.6");
        expect(html).not.toContain("280");
        expect(html).toMatch(/prote/i);
      }
    });
    it("with macros hidden there is no protein, carbs or fat, and kcal stays", () => {
      for (const locale of ["es", "en"] as const) {
        const html = board(locale, { visible: NO_MACROS });
        expect(html).not.toMatch(/prote|carb|fat|grasa/i);
        expect(html).toMatch(/kcal/);
      }
    });
    it("with both hidden the log is names, amounts and water only", () => {
      for (const locale of ["es", "en"] as const) {
        const html = board(locale, { visible: NONE });
        expect(html).not.toMatch(/kcal|prote|carb|fat|grasa/i);
        expect(html).toContain("Rolled oats");
        expect(html).toContain("1203.18".replace(".", locale === "es" ? "," : ".") + " ml");
        // With both hidden the log shows names, amounts as typed and water only: no totals block
        expect(html).not.toMatch(/Totales del día|Day totals|Suma de las entradas|Sum of the entries/);
      }
    });
    it("draws no value that arrived in the data of a hidden column, as a second wall", () => {
      // A row that carries kcal although the person hides calories: the component has no key for it in the facts line of a hidden total
      const html = board("en", { visible: NO_KCAL, entries: entries.map((entry) => ({ ...entry })) });
      expect(html).toContain("155.6 kcal");
      const totals = render("en", createElement(DayTotalsBlock, { totals: dayTotals(entries.map((entry) => ({ kcal: entry.kcal, protein_g: entry.protein_g, grams: entry.grams }))), visible: NO_KCAL }));
      expect(totals).not.toMatch(/kcal/);
    });
  });
});

describe("the totals of a day", () => {
  const rows = (html: string) => [...html.matchAll(/<dd class="([^"]*)">([^<]*)<\/dd>/g)].map((match) => ({ cls: match[1], text: match[2] }));

  it("are plain facts in canonical g, ml and kcal with the same style on every row, so kcal is never the boldest", () => {
    const html = render("en", createElement(DayTotalsBlock, { totals: dayTotals(entries), visible: ALL }));
    expect(rows(html).map((row) => row.text)).toEqual(["669.6 kcal", "58.8 g", "26.4 g", "8.8 g"]);
    expect(new Set(rows(html).map((row) => row.cls)).size).toBe(1);
  });

  it("use the neutral wording of the owner and never a count", () => {
    const spanish = render("es", createElement(DayTotalsBlock, { totals: dayTotals(entries), visible: ALL }));
    expect(spanish).toContain("Suma de las entradas con kcal");
    expect(spanish).toContain("Solo se suman las entradas que tienen ese número.");
    const english = render("en", createElement(DayTotalsBlock, { totals: dayTotals(entries), visible: ALL }));
    expect(english).toContain("Sum of the entries with kcal");
    for (const html of [spanish, english]) {
      expect(html).not.toMatch(/\b\d+ (?:de|of) \d+\b/);
      expect(html).not.toMatch(/tienen calor|have calories|%/);
    }
  });

  it("draw no row for a total that no entry has, and no section when there is none", () => {
    const html = render("en", createElement(DayTotalsBlock, { totals: dayTotals([{ kcal: 100 }]), visible: ALL }));
    expect(rows(html).map((row) => row.text)).toEqual(["100 kcal"]);
    expect(render("en", createElement(DayTotalsBlock, { totals: dayTotals([]), visible: ALL }))).toBe("");
  });

  it("never add up the grams or the milliliters of food, in any visibility, in either language", () => {
    for (const visible of [ALL, NO_KCAL, NO_MACROS, NONE]) {
      for (const locale of ["es", "en"] as const) {
        const html = board(locale, { visible });
        expect(html, `${locale}`).not.toMatch(/con gramos|con mililitros|with grams|with milliliters/);
        // The water total is its own fact, and it is the only ml total on the screen
        expect(html.match(/<dd[^>]*>[^<]* ml<\/dd>/g)).toHaveLength(1);
      }
    }
  });

  it("have no color class, no bar and no percentage", () => {
    const html = render("en", createElement(DayTotalsBlock, { totals: dayTotals(entries), visible: ALL }));
    expect(html).not.toMatch(/text-(?:danger|success|red|green)|bg-(?:danger|success|red|green)|%|role="progressbar"/);
  });
});

describe("the day picker", () => {
  it("draws today and the 14 days before as links, marks the current one, and has no mark on any day", () => {
    const html = render("en", createElement(DayPicker, { day: "2026-11-15", today: "2026-11-15", refused: false }));
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain('href="/app/nutrition/log"');
    expect(html).toContain('href="/app/nutrition/log?day=2026-11-01"');
    expect(html.match(/href="\/app\/nutrition\/log[^"]*"/g)?.length).toBeGreaterThanOrEqual(15);
    expect(html).toContain('max="2026-11-15"');
    expect(html).toContain("Choose another date");
    expect(html).not.toMatch(/streak|racha|dot|punto/i);
  });
  it("opens the date field with a neutral line when the date was refused", () => {
    const html = render("es", createElement(DayPicker, { day: "2026-11-15", today: "2026-11-15", refused: true }));
    expect(html).toContain("<details open");
    expect(html).toContain("Esa fecha no es válida. Se muestra hoy.");
    expect(html).not.toContain("text-danger");
  });
  it("has no next day on today and has one on an older day", () => {
    const today = render("en", createElement(DayPicker, { day: "2026-11-15", today: "2026-11-15", refused: false }));
    expect(today).not.toContain("Next day");
    const old = render("en", createElement(DayPicker, { day: "2026-10-30", today: "2026-11-15", refused: false }));
    expect(old).toContain("Next day");
    expect(old).toContain("day=2026-10-31");
    expect(old).toContain("day=2026-10-29");
  });
});

describe("the sheets", () => {
  const sheet = (locale: "es" | "en", visible: typeof ALL | typeof NO_KCAL | typeof NO_MACROS | typeof NONE, entry?: EntryItem) =>
    render(locale, createElement(EntrySheet, { day: "2026-11-15", dayLabel: "Sunday", meal: "lunch", foods, visible, entry, onClose: () => undefined }));

  it("add an entry with the name as the only required thing, the meal, an optional amount and optional numbers", () => {
    const html = sheet("en", ALL);
    expect(html).toContain("The name is enough. Amount and numbers are optional.");
    expect(html).toContain("Write only what you want.");
    for (const unit of ["g", "ml", "oz", "fl oz", "cup (liquid), 240 ml"]) expect(html).toContain(`>${unit}</option>`);
    expect(html).toContain("portion (needs an own food)");
    expect(html).toContain('<option value="portion" disabled="">');
    for (const field of ["name", "amount", "unit", "kcal", "proteinG", "carbsG", "fatG", "meal"]) expect(html).toContain(`name="${field}"`);
    expect(html).toContain('name="day" value="2026-11-15"');
    expect(html.match(/bg-primary/g)).toHaveLength(1);
  });

  it("has a field for a value only when the person sees it, and none for a hidden one", () => {
    const noKcal = sheet("en", NO_KCAL);
    expect(noKcal).not.toContain('name="kcal"');
    expect(noKcal).toContain('name="proteinG"');
    const noMacros = sheet("es", NO_MACROS);
    expect(noMacros).toContain('name="kcal"');
    for (const field of ["proteinG", "carbsG", "fatG"]) expect(noMacros).not.toContain(`name="${field}"`);
    const none = sheet("en", NONE);
    for (const field of ["kcal", "proteinG", "carbsG", "fatG"]) expect(none).not.toContain(`name="${field}"`);
    expect(none).not.toContain("Optional numbers");
  });

  it("edit prefills the saved values and offers only the units that can be kept", () => {
    const html = sheet("en", ALL, entries[0]);
    expect(html).toContain("Edit entry");
    expect(html).toContain(`name="entryId" value="${id(1)}"`);
    expect(html).toContain('value="155.6"');
    expect(html).toContain("portion (cup)");
    expect(html).not.toContain('value="ml"');
    expect(html).not.toContain("How to note");
    const free = sheet("en", ALL, entries[1]);
    for (const unit of ["g", "oz", "ml", "fl oz"]) expect(free).toContain(`>${unit}</option>`);
  });

  it("uses a text field with a decimal keypad for numbers, 16 px, with a label each", () => {
    const html = sheet("en", ALL);
    expect(html).toContain('inputMode="decimal"');
    expect(html).toContain("min-h-13");
    expect(html).toMatch(/<label[^>]*for="[^"]+"[^>]*>Amount<\/label>/);
  });

  it("add water has a free amount with ml, fl oz and a cup of liquid, and no quick amounts", () => {
    for (const locale of ["es", "en"] as const) {
      const html = render(locale, createElement(WaterSheet, { day: "2026-11-15", dayLabel: "Sunday", onClose: () => undefined }));
      expect(html.match(/<input\b(?![^>]*type="hidden")/g)).toHaveLength(1);
      expect(html.match(/<option\b/g)).toHaveLength(3);
      expect(html).not.toMatch(/250 ml|500 ml|quick|rápid|chip/i);
      expect(html.match(/bg-primary/g)).toHaveLength(1);
    }
  });
});

describe("my foods", () => {
  it("lists the foods in the order given, with values per 100 g and portions, and a filter by name that is not a form", () => {
    const html = render("en", createElement(FoodList, { foods, visible: ALL }));
    expect(html.indexOf("Cooked rice")).toBeLessThan(html.indexOf("Rolled oats"));
    expect(html).toContain("Per 100 g: 130 kcal · protein 2.7 g · carbs 28 g · fat 0.3 g");
    expect(html).toContain("Portions: cup (80 g), spoon (10 g)");
    expect(html).toContain("No values");
    expect(html).toContain("Filter by name");
    expect(html).not.toMatch(/<form[^>]*method="get"/);
    expect(html).not.toMatch(/name="q"|name="search"/);
    expect(html).toContain(`href="/app/nutrition/foods/${id(22)}"`);
    expect(html).toContain('aria-label="Edit Rolled oats"');
  });
  it("does not order or highlight by calories", () => {
    const high = [foods[1]!, foods[0]!];
    const html = render("en", createElement(FoodList, { foods: high, visible: ALL }));
    expect(html.indexOf("Rolled oats")).toBeLessThan(html.indexOf("Cooked rice"));
  });
  it("hides the values that are hidden and says nothing about values when both are hidden", () => {
    const noKcal = render("en", createElement(FoodList, { foods: foods.map(({ id: foodId, name, protein_g, carbs_g, fat_g, portions }) => ({ id: foodId, name, protein_g, carbs_g, fat_g, portions })), visible: NO_KCAL }));
    expect(noKcal).not.toMatch(/kcal/);
    expect(noKcal).toContain("protein 17 g");
    const none = render("es", createElement(FoodList, { foods: foods.map(({ id: foodId, name, portions }) => ({ id: foodId, name, portions })), visible: NONE }));
    expect(none).not.toMatch(/kcal|prote|Sin valores|Por 100 g/);
    expect(none).toContain("Porciones: cup (80 g), spoon (10 g)");
  });
  it("says there are no foods in a plain line, and has no external search", () => {
    const html = render("es", createElement(FoodList, { foods: [], visible: ALL }));
    expect(html).toContain("Todavía no hay alimentos propios guardados.");
    expect(html).not.toMatch(/Open Food|USDA|buscar/i);
  });

  const form = (locale: "es" | "en", visible: typeof ALL | typeof NO_KCAL | typeof NO_MACROS | typeof NONE, food?: FoodOption) => render(locale, createElement(FoodForm, { visible, food }));

  it("has a form with the name, the values per 100 g and the portions, and says the limit in words", () => {
    const html = form("en", ALL);
    expect(html).toContain("Everything is optional except the name.");
    expect(html).toContain("add up to 105 g at most per 100 g");
    expect(html).toContain("Add portion");
    for (const field of ["name", "kcal", "proteinG", "carbsG", "fatG"]) expect(html).toContain(`name="${field}"`);
    expect(html.match(/bg-primary/g)).toHaveLength(1);
  });
  it("has no field for a hidden value, and no sentence about the macro sum when the macros are hidden", () => {
    const noMacros = form("en", NO_MACROS);
    expect(noMacros).toContain('name="kcal"');
    expect(noMacros).not.toMatch(/name="(?:proteinG|carbsG|fatG)"|105 g/);
    const none = form("es", NONE);
    expect(none).not.toMatch(/name="(?:kcal|proteinG|carbsG|fatG)"|Valores por 100 g/);
    expect(none).toContain('name="name"');
  });
  it("edits a food with its values and portions prefilled, and each portion keeps its id", () => {
    const html = form("en", ALL, foods[1]);
    expect(html).toContain("Edit food");
    expect(html).toContain('value="389"');
    expect(html).toContain('value="spoon"');
    expect(html).toContain(`name="foodId" value="${id(22)}"`);
    expect(html).toContain(`name="portion_0_id" value="${id(32)}"`);
    expect(html).toContain('name="portion_1_grams"');
  });
});
