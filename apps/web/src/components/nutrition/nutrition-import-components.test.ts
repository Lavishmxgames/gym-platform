// @vitest-environment jsdom
import { buildNutritionImportPreview, parseNutritionText, type NutritionImportPreview, type OwnFood } from "@gym/shared";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

const mocks = vi.hoisted(() => ({ menu: vi.fn(), targets: vi.fn(), preview: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({ Link: "a", usePathname: () => "/app/nutrition/import" }));
vi.mock("@/app/actions/nutrition-import", () => ({
  previewNutritionImportAction: (previous: unknown, data: FormData) => mocks.preview(previous, data),
  saveImportedMenuAction: (previous: unknown, data: FormData) => mocks.menu(previous, data),
  saveImportedTargetsAction: (previous: unknown, data: FormData) => mocks.targets(previous, data),
}));

import { NutritionImport } from "./import-form";
import { ImportIssues, ImportPreview } from "./import-preview";

// The import screen and its preview (issue 211): drawn on the server the way the page does it, then driven in a DOM for the decisions and the two steps.
// Fictitious fixtures and real message keys (a missing translation is an error). Numbers the person hides are never in the markup.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const messagesOf = (locale: "es" | "en") => (locale === "en" ? en : es);
const wrap = (locale: "es" | "en", node: ReactElement) =>
  createElement(NextIntlClientProvider, { locale, messages: messagesOf(locale), timeZone: "UTC", onError: (error: Error) => { throw error; }, children: node });
const render = (locale: "es" | "en", node: ReactElement) => renderToString(wrap(locale, node));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const source = JSON.stringify({
  version: 1,
  name: "Example menu",
  notes: "A made up note",
  targets: [{ kcal: 4321.87, proteinG: 91.11, waterMl: 2345 }, { weekday: 6, kcal: 4322.87 }],
  foods: [{ name: "Example oats", kcalPer100g: 876.54, proteinPer100g: 12.5, portions: [{ label: "cup", grams: 90 }] }],
  menu: [
    { meals: [{ meal: "breakfast", items: [{ food: "Example oats", amount: 1.5, unit: "portion", portion: "cup", kcal: 7777.77, proteinG: 654.32 }, { text: "Tea", amount: 1, unit: "cup_liquid", notes: "As you like it" }, { food: "Mystery bread", amount: 50, unit: "g" }, { text: "Something sweet" }] }] },
    { weekday: 6, meals: [{ meal: "dinner", items: [{ text: "Soup", amount: 250, unit: "ml" }] }] },
  ],
});
const doc = (() => {
  const parsed = parseNutritionText(source);
  if (!parsed.ok) throw new Error("fixture");
  return parsed.doc;
})();
const mine: OwnFood[] = [{ id: id(5), name: "Sourdough", portions: [] }];
const previewOf = (visible = { kcal: true, macros: true, water: true }, own: OwnFood[] = mine): NutritionImportPreview => buildNutritionImportPreview(doc, own, visible);
const props = (preview: NutritionImportPreview) => ({ preview, text: source, today: "2026-11-15", lastDay: "2027-11-16", headingRef: null });

describe("the first view, empty", () => {
  it.each(["es", "en"] as const)("shows the file, the paste box and one filled button, in %s", (locale) => {
    const html = render(locale, createElement(NutritionImport, { today: "2026-11-15", lastDay: "2027-11-16" }));
    expect(html).toContain('type="file"');
    expect(html).toContain("<textarea");
    expect(html).toContain(messagesOf(locale).Nutrition.import.privacyNote.replace(/&/g, "&amp;"));
    expect(html.match(/bg-primary/g)).toHaveLength(1);
    expect(html).not.toMatch(/\sstyle=/);
    expect(html).not.toMatch(/prompt|assistant prompt/i);
  });

  it("accepts json and markdown files and labels both controls", () => {
    const html = render("en", createElement(NutritionImport, { today: "2026-11-15", lastDay: "2027-11-16" }));
    expect(html).toMatch(/accept="\.json,\.md,\.markdown,/);
    expect(html).toContain("Choose a file");
    expect(html).toContain("Or paste the text here");
    expect(html.match(/<label\b/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe("the preview", () => {
  it.each(["es", "en"] as const)("shows the name, the targets, the foods and the menu by weekday and meal with the amounts as typed, in %s", (locale) => {
    const html = render(locale, createElement(ImportPreview, props(previewOf())));
    for (const text of ["Example menu", "A made up note", "Example oats", "Mystery bread", "Tea", "Something sweet", "Soup", "As you like it"]) expect(html, text).toContain(text);
    // The amounts as typed: a portion keeps its own label, a liquid cup is a liquid cup
    expect(html).toContain("1.5 cup".replace(".", locale === "es" ? "," : "."));
    expect(html).toContain(locale === "es" ? "taza (líquido)" : "cup (liquid)");
    expect(html).toContain(locale === "es" ? "sin cantidad" : "no amount");
    expect(html.toLowerCase()).toContain(locale === "es" ? "sábado" : "saturday");
    expect(html).toContain(locale === "es" ? "Todos los días" : "Every day");
  });

  it("has no total, no comparison with the targets, no percentage and no bar", () => {
    const html = render("en", createElement(ImportPreview, props(previewOf())));
    expect(html).not.toMatch(/\btotal\b|%|remaining|progress|role="progressbar"|<meter|<progress/i);
    expect(html).not.toMatch(/text-danger|text-success|bg-danger|bg-success/);
  });

  it("lists the foods with what will happen to each one and asks for an answer only where one is needed", () => {
    const html = render("en", createElement(ImportPreview, props(previewOf())));
    expect(html).toContain("Will be created as an own food");
    expect(html).toContain("Not in your foods");
    expect(html).toContain("What to do with Mystery bread");
    expect(html).toContain("Use this food of mine: Sourdough");
    expect(html).toContain("Choose what to do with 1 food before saving the menu.");
    // The created food has a choice too (create or keep as text) and shows its own portion
    expect(html).toContain("Create as an own food");
    expect(html).toContain("cup 90 g");
  });

  it("says that a line has no amount in neutral words, and that the file has no targets when it has none", () => {
    const html = render("en", createElement(ImportPreview, props(previewOf())));
    expect(html).toContain("1 line has no amount");
    const bare = parseNutritionText(JSON.stringify({ version: 1, name: "Bare", menu: [{ meals: [{ meal: "lunch", items: [{ text: "Tea" }] }] }] }));
    if (!bare.ok) throw new Error("fixture");
    const html2 = render("es", createElement(ImportPreview, props(buildNutritionImportPreview(bare.doc, [], { kcal: true, macros: true, water: true }))));
    expect(html2).toContain("El archivo no trae objetivos.");
    expect(html2).not.toContain("Usar los objetivos del archivo");
  });

  describe("hidden numbers", () => {
    it("draws every number when nothing is hidden", () => {
      const html = render("en", createElement(ImportPreview, props(previewOf())));
      for (const value of ["4,321.87", "4,322.87", "7,777.77", "654.32", "876.54"]) expect(html, value).toContain(value);
      expect(html).not.toContain("Some numbers in the file are not shown");
    });

    // Numbers as each language writes them
    const shown = (locale: "es" | "en", value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
    it.each([
      ["calories", { kcal: false, macros: true, water: true }, [4321.87, 4322.87, 7777.77, 876.54], [654.32, 91.11]],
      ["macros", { kcal: true, macros: false, water: true }, [654.32, 91.11, 12.5], [4321.87, 7777.77]],
      ["both", { kcal: false, macros: false, water: true }, [4321.87, 4322.87, 7777.77, 654.32, 91.11, 12.5, 876.54], [2345]],
    ] as const)("draws no %s anywhere in the page, and says so in words", (_label, visible, gone, kept) => {
      for (const locale of ["es", "en"] as const) {
        // The icons are drawn with numbers of their own (a path), which are not values of the file
        const html = render(locale, createElement(ImportPreview, props(previewOf(visible)))).replace(/<svg[\s\S]*?<\/svg>/g, "");
        for (const value of gone) {
          expect(html, `${locale} ${value}`).not.toContain(shown(locale, value));
          expect(html, `${locale} ${value}`).not.toContain(String(value));
        }
        for (const value of kept) expect(html, `${locale} ${value}`).toContain(shown(locale, value));
        expect(html).toContain(messagesOf(locale).Nutrition.import.hiddenValues);
      }
    });

    it("tells a row of targets whose numbers are all hidden, instead of drawing an empty row", () => {
      const html = render("en", createElement(ImportPreview, props(previewOf({ kcal: false, macros: true, water: true }))));
      expect(html).toContain("Every number in this row is hidden by your choice.");
    });

    it("disables the box and says why when a row has only hidden numbers, in both languages (reviewer decision 4)", () => {
      for (const locale of ["es", "en"] as const) {
        const blocked = render(locale, createElement(ImportPreview, props(previewOf({ kcal: false, macros: true, water: true }))));
        expect(blocked, locale).toContain(messagesOf(locale).Nutrition.import.targetsBlocked);
        expect(blocked, locale).toMatch(/<input[^>]*name="useTargets"[^>]*disabled=""|<input[^>]*disabled=""[^>]*name="useTargets"/);
        expect(blocked, locale).toContain('href="/app/account#nutrition"');
        // The button of the step is disabled too
        expect(blocked, locale).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>${messagesOf(locale).Nutrition.saveTargets.replace(/[.*+?^$()|[\\]\\]/g, "\\$&")}`));
        const open = render(locale, createElement(ImportPreview, props(previewOf())));
        expect(open, locale).not.toContain(messagesOf(locale).Nutrition.import.targetsBlocked);
        expect(open, locale).not.toMatch(/<input[^>]*name="useTargets"[^>]*disabled=""|<input[^>]*disabled=""[^>]*name="useTargets"/);
      }
    });

    it("lifts the block when the matching flag shows the row again", () => {
      const html = render("en", createElement(ImportPreview, props(previewOf({ kcal: true, macros: false, water: true }))));
      expect(html).not.toContain("only numbers that you chose to hide");
    });

    it("draws no water and says so in words when the water is hidden", () => {
      const html = render("en", createElement(ImportPreview, props(previewOf({ kcal: true, macros: true, water: false })))).replace(/<svg[\s\S]*?<\/svg>/g, "");
      expect(html).not.toContain("2,345");
      expect(html).not.toContain("2345");
      expect(html).toContain(messagesOf("en").Nutrition.import.hiddenValues);
    });

    it("keeps the text of the file out of the markup: it travels with the form from the memory of the browser, not in hidden fields", () => {
      const html = render("en", createElement(ImportPreview, props(previewOf({ kcal: false, macros: false, water: true }))));
      expect(html).not.toContain('type="hidden"');
      expect(html).not.toContain('name="file"');
      expect(html).not.toContain('name="decisions"');
    });
  });

  it("has one filled button: the save of the menu, and the targets step is a secondary button that starts disabled", () => {
    const html = render("en", createElement(ImportPreview, props(previewOf())));
    expect(html.match(/bg-primary/g)).toHaveLength(1);
    expect(html).toContain("Save the menu as a draft");
    expect(html).toContain("Use these targets from");
    expect(html).toMatch(/type="checkbox"[^>]*name="useTargets"|name="useTargets"[^>]*type="checkbox"/);
    expect(html).not.toMatch(/name="useTargets"[^>]*checked=""/);
  });

  it("makes the targets button the filled one when the file has no menu", () => {
    const only = parseNutritionText(JSON.stringify({ version: 1, name: "Targets only", targets: [{ kcal: 2000 }] }));
    if (!only.ok) throw new Error("fixture");
    const html = render("en", createElement(ImportPreview, props(buildNutritionImportPreview(only.doc, [], { kcal: true, macros: true, water: true }))));
    expect(html.match(/bg-primary/g)).toHaveLength(1);
    expect(html).not.toContain("Save the menu as a draft");
    expect(html).toContain("The file has no menu.");
  });

  it("keeps the targets step and the menu step apart: two forms, two actions, the hidden checkbox is the only way to the targets", () => {
    const html = render("en", createElement(ImportPreview, props(previewOf())));
    expect(html.match(/<form\b/g)).toHaveLength(2);
    expect(html.match(/name="useTargets"/g)).toHaveLength(1);
  });

  it("uses the semantics a screen reader needs: one h2 per block, headings in order, labelled regions, no h1", () => {
    const html = render("en", createElement(ImportPreview, props(previewOf())));
    expect(html).not.toMatch(/<h1\b/);
    expect(html.match(/<h2\b/g)?.length).toBeGreaterThanOrEqual(5);
    expect(html).toMatch(/<h3[^>]*>Every day/);
    expect(html).toMatch(/<h4[^>]*>Breakfast/);
    expect(html).toMatch(/aria-labelledby="import-menu-title"/);
  });
});

describe("the worst case: 560 unknown foods against 500 own foods", () => {
  const items = Array.from({ length: 560 }, (_, index) => ({ food: `Unknown ${index}` }));
  const worst = parseNutritionText(JSON.stringify({ version: 1, name: "Worst", menu: Array.from({ length: 8 }, (_, d) => ({ weekday: d === 7 ? undefined : d + 1, meals: Array.from({ length: 8 }, (_m, m) => ({ meal: "lunch", items: items.slice((d * 8 + m) * 9, (d * 8 + m) * 9 + 9) })) })) }));
  const own: OwnFood[] = Array.from({ length: 500 }, (_, index) => ({ id: id(index + 1), name: `Own food number ${index}`, portions: [] }));

  it("draws at most one page of rows with their lists, in a bounded page, and offers more", () => {
    if (!worst.ok) throw new Error("fixture");
    const preview = buildNutritionImportPreview(worst.doc, own, { kcal: true, macros: true, water: true });
    expect(JSON.stringify(preview).length).toBeLessThan(200_000);
    const html = render("en", createElement(ImportPreview, props(preview)));
    // 20 rows, each with a list of 500 foods and 2 more options, instead of 560 rows
    expect(html.match(/<select\b/g)).toHaveLength(20);
    expect(html.match(/<option\b/g)?.length).toBeLessThanOrEqual(20 * 503);
    expect(html.length).toBeLessThan(2_500_000);
    expect(html).toContain("Show more foods");
    expect(html).toContain("Choose what to do with 560 foods before saving the menu.");
  });
});

describe("the problems of a file", () => {
  it.each(["es", "en"] as const)("shows a line and a fixed sentence for each problem, and never a text of the file, in %s", (locale) => {
    const html = render(locale, createElement(ImportIssues, { issues: [{ line: 4, code: "unknown_key" }, { line: null, code: "file_too_large" }, { line: 12, code: "md_number_ambiguous" }], truncated: 2 }));
    expect(html).toContain(locale === "es" ? "Línea 4" : "Line 4");
    expect(html).toContain(locale === "es" ? "Línea 12" : "Line 12");
    expect(html).toContain(locale === "es" ? "Sin línea" : "No line");
    expect(html).toContain(messagesOf(locale).Nutrition.import.errors.unknown_key);
    expect(html).toContain(locale === "es" ? "5 problemas" : "5 problems");
    expect(html).toContain('role="alert"');
  });

  it("has a sentence for every code the parser can give", async () => {
    const { NUTRITION_IMPORT_CODES } = await import("@gym/shared");
    for (const code of NUTRITION_IMPORT_CODES) {
      const html = render("en", createElement(ImportIssues, { issues: [{ line: 1, code }] }));
      expect(html, code).not.toContain(`Nutrition.import.errors.${code}`);
    }
  });
});

describe("the decisions and the two steps, in a DOM", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mocks.menu.mockReset().mockResolvedValue({ saved: true });
    mocks.targets.mockReset().mockResolvedValue({ saved: true });
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const mount = async (preview: NutritionImportPreview) => {
    await act(async () => {
      root.render(wrap("en", createElement(ImportPreview, props(preview))));
    });
  };
  const button = (name: RegExp) => [...container.querySelectorAll("button")].find((candidate) => name.test(candidate.textContent ?? ""));
  const change = async (element: HTMLSelectElement | HTMLInputElement, value: string) => {
    await act(async () => {
      const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(element, value);
      element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
    });
  };

  it("keeps the save of the menu disabled until the unknown food has an answer, then sends the answer", async () => {
    await mount(previewOf());
    const save = button(/Save the menu as a draft/);
    expect(save).toBeDefined();
    expect(save?.disabled).toBe(true);
    const select = [...container.querySelectorAll("select")].find((candidate) => candidate.getAttribute("aria-required") === "true") as HTMLSelectElement;
    await change(select, "text");
    expect(button(/Save the menu as a draft/)?.disabled).toBe(false);
    await act(async () => {
      button(/Save the menu as a draft/)?.click();
    });
    expect(JSON.parse(String((mocks.menu.mock.calls[0]![1] as FormData).get("decisions")))).toEqual({ "mystery bread": { action: "text" }, "example oats": { action: "create" } });
  });

  it("starts a created food as `create` and lets the person keep it as text instead", async () => {
    await mount(previewOf());
    const select = [...container.querySelectorAll("select")].find((candidate) => candidate.querySelector('option[value="create"]')) as HTMLSelectElement;
    expect(select.value).toBe("create");
    await change(select, "text");
    const other = [...container.querySelectorAll("select")].find((candidate) => candidate.getAttribute("aria-required") === "true") as HTMLSelectElement;
    await change(other, `use:${id(5)}`);
    await act(async () => {
      button(/Save the menu as a draft/)?.click();
    });
    expect(JSON.parse(String((mocks.menu.mock.calls[0]![1] as FormData).get("decisions")))).toEqual({ "example oats": { action: "text" }, "mystery bread": { action: "use", foodId: id(5) } });
  });

  it("sends the menu form with the file and the answers, and shows that it was saved as a draft", async () => {
    await mount(previewOf());
    const select = [...container.querySelectorAll("select")].find((candidate) => candidate.getAttribute("aria-required") === "true") as HTMLSelectElement;
    await change(select, "text");
    await act(async () => {
      button(/Save the menu as a draft/)?.click();
    });
    expect(mocks.menu).toHaveBeenCalledTimes(1);
    const data = mocks.menu.mock.calls[0]![1] as FormData;
    expect(data.get("file")).toBe(source);
    expect(data.has("useTargets")).toBe(false);
    expect(container.textContent).toContain("The menu was saved as a draft.");
    // The button goes away once saved: a second click cannot make a second menu
    expect(button(/Save the menu as a draft/)).toBeUndefined();
    expect(mocks.targets).not.toHaveBeenCalled();
  });

  it("keeps the targets step off until the box is ticked, then sends the box, the date and the file, and never the menu", async () => {
    await mount(previewOf());
    const save = () => button(/Save targets/);
    expect(save()?.disabled).toBe(true);
    const box = container.querySelector<HTMLInputElement>('input[name="useTargets"]')!;
    expect(box.checked).toBe(false);
    await act(async () => {
      box.click();
    });
    expect(save()?.disabled).toBe(false);
    await change(container.querySelector<HTMLInputElement>('input[name="validFrom"]')!, "2026-12-01");
    expect(container.textContent).toContain("Use these targets from");
    await act(async () => {
      save()?.click();
    });
    expect(mocks.targets).toHaveBeenCalledTimes(1);
    const data = mocks.targets.mock.calls[0]![1] as FormData;
    expect(data.get("useTargets")).toBe("on");
    expect(data.get("validFrom")).toBe("2026-12-01");
    expect(data.get("file")).toBe(source);
    expect(data.has("decisions")).toBe(false);
    expect(mocks.menu).not.toHaveBeenCalled();
    expect(container.textContent).toContain("The targets were saved from");
  });

  it("shows an error as a fixed sentence and the date error under the date field, never text from the server", async () => {
    mocks.targets.mockResolvedValue({ error: "invalid_input", fieldErrors: { validFrom: "duplicate_group" } });
    mocks.menu.mockResolvedValue({ error: "limit_reached" });
    await mount(previewOf());
    const select = [...container.querySelectorAll("select")].find((candidate) => candidate.getAttribute("aria-required") === "true") as HTMLSelectElement;
    await change(select, "text");
    await act(async () => {
      button(/Save the menu as a draft/)?.click();
    });
    expect(container.textContent).toContain("You reached a maximum of what can be saved.");
    await act(async () => {
      container.querySelector<HTMLInputElement>('input[name="useTargets"]')!.click();
    });
    await act(async () => {
      button(/Save targets/)?.click();
    });
    expect(container.textContent).toContain("A group already starts on that day.");
    expect(container.querySelector('input[name="validFrom"]')?.getAttribute("aria-invalid")).toBe("true");
  });

  it("shows a date problem under the date field only, without the general sentence", async () => {
    mocks.targets.mockResolvedValue({ error: "invalid_input", fieldErrors: { validFrom: "date_past" } });
    await mount(previewOf());
    await act(async () => {
      container.querySelector<HTMLInputElement>('input[name="useTargets"]')!.click();
    });
    await act(async () => {
      button(/Save targets/)?.click();
    });
    expect(container.textContent).toContain(en.Nutrition.errors.date_past);
    expect(container.textContent).not.toContain(en.Nutrition.import.errors.invalid_file);
  });

  it("says that a food of the file with an own food of the same name uses the own values", async () => {
    await mount(buildNutritionImportPreview(doc, [{ id: id(8), name: "example oats", portions: [{ label: "cup", grams: 80 }] }], { kcal: true, macros: true, water: true }));
    expect(container.textContent).toContain("The values of your own food are used, not the ones in the file.");
  });

  it("shows the lines of a refused save", async () => {
    mocks.menu.mockResolvedValue({ error: "invalid_file", issues: [{ line: 7, code: "portion_not_in_food" }] });
    await mount(previewOf({ kcal: true, macros: true, water: true }, []));
    const select = [...container.querySelectorAll("select")].find((candidate) => candidate.getAttribute("aria-required") === "true") as HTMLSelectElement;
    await change(select, "text");
    await act(async () => {
      button(/Save the menu as a draft/)?.click();
    });
    expect(container.textContent).toContain("Line 7");
    expect(container.textContent).toContain(en.Nutrition.import.errors.portion_not_in_food);
  });
});

describe("the checking of a file, in a DOM", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mocks.preview.mockReset().mockResolvedValue({});
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });
  const mount = async () => {
    await act(async () => {
      root.render(wrap("en", createElement(NutritionImport, { today: "2026-11-15", lastDay: "2027-11-16" })));
    });
  };
  const type = async (text: string) => {
    const area = container.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area, text);
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const check = () => [...container.querySelectorAll("button")].find((candidate) => /Check the file/.test(candidate.textContent ?? ""))!;

  it("asks for a file or a text when the box is empty, and sends nothing", async () => {
    await mount();
    await act(async () => {
      check().click();
    });
    expect(container.textContent).toContain("Choose a file or paste the text.");
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it("sends the pasted text to the server for the preview", async () => {
    await mount();
    await type("# Pasted menu");
    await act(async () => {
      check().click();
    });
    expect(mocks.preview).toHaveBeenCalledTimes(1);
    expect((mocks.preview.mock.calls[0]![1] as FormData).get("file")).toBe("# Pasted menu");
  });

  it("shows the problems with their lines and moves the focus to their heading", async () => {
    mocks.preview.mockResolvedValue({ error: "invalid_file", issues: [{ line: 3, code: "md_line_unexpected" }], truncated: 0 });
    await mount();
    await type("# A\n\nprose");
    await act(async () => {
      check().click();
    });
    expect(container.textContent).toContain("The file has problems");
    expect(container.textContent).toContain("Line 3");
    expect(document.activeElement?.id).toBe("import-errors-title");
  });

  it("shows the preview, focuses its heading and turns the check button into a secondary one", async () => {
    mocks.preview.mockResolvedValue({ preview: previewOf() });
    await mount();
    await type(source);
    await act(async () => {
      check().click();
    });
    expect(container.textContent).toContain("Preview");
    expect(document.activeElement?.id).toBe("import-preview-title");
    expect(check().className).not.toContain("bg-primary");
    expect(container.querySelectorAll("button.bg-primary")).toHaveLength(1);
    // The text that is sent when saving is the text that was checked, even if the box is edited afterwards
    await type("changed after the check");
    await act(async () => {
      [...container.querySelectorAll("button")].find((candidate) => /Check the file/.test(candidate.textContent ?? ""))?.click();
    });
    expect(mocks.preview).toHaveBeenCalledTimes(2);
  });

  it("saves the text that was CHECKED, not what the box holds after an edit", async () => {
    const plain = JSON.stringify({ version: 1, name: "Plain", menu: [{ meals: [{ meal: "lunch", items: [{ text: "Tea", amount: 1, unit: "cup_liquid" }] }] }] });
    const parsed = parseNutritionText(plain);
    if (!parsed.ok) throw new Error("fixture");
    mocks.preview.mockResolvedValue({ preview: buildNutritionImportPreview(parsed.doc, [], { kcal: true, macros: true, water: true }) });
    mocks.menu.mockResolvedValue({ saved: true });
    await mount();
    await type(plain);
    await act(async () => {
      check().click();
    });
    await type("changed after the check");
    await act(async () => {
      [...container.querySelectorAll("button")].find((candidate) => /Save the menu as a draft/.test(candidate.textContent ?? ""))?.click();
    });
    expect(mocks.menu).toHaveBeenCalledTimes(1);
    expect((mocks.menu.mock.calls[0]![1] as FormData).get("file")).toBe(plain);
  });

  it("refuses a pasted text above 100 KB in bytes before sending it, also with multi byte characters", async () => {
    await mount();
    await type("€".repeat(40_000));
    await act(async () => {
      check().click();
    });
    expect(container.textContent).toContain("The file is larger than 100 KB.");
    await type("x".repeat(100_001));
    await act(async () => {
      check().click();
    });
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it("tells a service error with a fixed sentence", async () => {
    mocks.preview.mockResolvedValue({ error: "unavailable" });
    await mount();
    await type("# A");
    await act(async () => {
      check().click();
    });
    expect(container.textContent).toContain(en.Nutrition.errors.unavailable);
  });
});
