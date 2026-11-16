import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

vi.mock("@/i18n/navigation", () => ({ Link: "a", usePathname: () => "/app/nutrition/targets" }));
vi.mock("@/app/actions/nutrition-targets", () => ({ updateTargetAction: async () => ({}), deleteTargetAction: async () => undefined, saveTargetGroupAction: async () => ({}) }));
vi.mock("@/app/actions/nutrition", () => ({ activateNutritionAction: async () => ({}), saveNutritionPreferencesAction: async () => ({}) }));

import { NutritionFooter } from "./nutrition-footer";
import { LowTargetNote } from "./low-target-note";
import { TargetRowActions } from "./target-row-actions";
import { ValueFields } from "./value-fields";
import { NutritionSectionNav } from "./section-nav";
import { currentNutritionSection, NUTRITION_HOME_HREF, NUTRITION_SECTIONS } from "@/lib/nutrition-sections";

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

const all = { kcal: true, macros: true, water: true } as const;

describe("the sections of nutrition", () => {
  it("are the log, the menus, my foods and the targets, each a page that exists, and the entrance is the log", () => {
    expect(NUTRITION_SECTIONS.map((section) => section.id)).toEqual(["log", "menus", "foods", "targets"]);
    expect(NUTRITION_SECTIONS.map((section) => section.href)).toEqual(["/app/nutrition/log", "/app/nutrition/menus", "/app/nutrition/foods", "/app/nutrition/targets"]);
    expect(NUTRITION_HOME_HREF).toBe("/app/nutrition/log");
  });

  it("knows the section of a path", () => {
    expect(currentNutritionSection("/app/nutrition/targets")).toBe("targets");
    expect(currentNutritionSection("/app/nutrition/log")).toBe("log");
    // The page of saved data (issue 226) is not a section: it never shows in the section control, and nothing in the navigation points to it
    expect(currentNutritionSection("/app/nutrition/saved-data")).toBeNull();
    expect(NUTRITION_SECTIONS.map((section) => section.href)).not.toContain("/app/nutrition/saved-data");
    expect(currentNutritionSection("/app/nutrition/menus")).toBe("menus");
    expect(currentNutritionSection("/app/nutrition/menus/abc")).toBe("menus");
    expect(currentNutritionSection("/app/nutrition/foods/new")).toBe("foods");
    expect(currentNutritionSection("/app/nutrition/foods/abc")).toBe("foods");
    expect(currentNutritionSection("/app/nutrition/targets/")).toBe("targets");
    expect(currentNutritionSection("/app/nutrition")).toBeNull();
    expect(currentNutritionSection("/app/nutrition/targetsx")).toBeNull();
  });

  it("draws the section control with three links, the current one marked, in both languages", () => {
    for (const [locale, names] of [["es", ["Registro", "Mis alimentos", "Objetivos"]], ["en", ["Log", "My foods", "Targets"]]] as const) {
      const html = render(locale, createElement(NutritionSectionNav, { current: "foods" }));
      for (const name of names) expect(html).toContain(name);
      expect(html.match(/aria-current="page"/g)).toHaveLength(1);
      for (const href of ["/app/nutrition/log", "/app/nutrition/foods", "/app/nutrition/targets"]) expect(html).toContain(`href="${href}"`);
    }
  });
});

describe("the foot of a nutrition screen (owner decision 5)", () => {
  it("links to the settings in My account, anchored on the nutrition block, and holds the notice", () => {
    for (const [locale, link, notice] of [
      ["es", "Ajustes de nutrición en Mi cuenta", "habla con un profesional de la salud"],
      ["en", "Nutrition settings in My account", "talk to a health professional"],
    ] as const) {
      const html = render(locale, createElement(NutritionFooter));
      expect(html).toContain('href="/app/account#nutrition"');
      expect(html).toContain(link);
      expect(html).toContain(notice);
      expect(html).toContain("<details");
    }
  });
});

describe("the number fields", () => {
  const fields = (visible: { kcal: boolean; macros: boolean; water: true }, errors?: Record<string, never>) =>
    render("en", createElement(ValueFields, { prefix: "all_", visible, values: { all_kcal: "2200" }, onChange: () => undefined, errors: errors as never }));

  it("draw a field per visible value and none for a hidden one", () => {
    expect(fields(all).match(/<input\b/g)).toHaveLength(5);
    expect(fields({ kcal: false, macros: true, water: true }).match(/<input\b/g)).toHaveLength(4);
    expect(fields({ kcal: true, macros: false, water: true }).match(/<input\b/g)).toHaveLength(2);
    const water = fields({ kcal: false, macros: false, water: true });
    expect(water.match(/<input\b/g)).toHaveLength(1);
    expect(water).toContain('name="all_waterMl"');
    expect(water).not.toMatch(/kcal|Protein|Carbohydrate|Fat/);
  });

  it("label each one, ask for a decimal keypad, never autofill and keep the typed text", () => {
    const html = fields(all);
    expect(html).toContain('inputMode="decimal"');
    expect(html.match(/autoComplete="off"/g)).toHaveLength(5);
    expect(html).toMatch(/<label[^>]*>kcal<\/label>/);
    expect(html).toContain('value="2200"');
  });

  it("put an error under its field, with the maximum in the text, linked to the field", () => {
    const html = render("en", createElement(ValueFields, { prefix: "all_", visible: all, values: {}, onChange: () => undefined, errors: { all_kcal: "range", all_fatG: "number" } }));
    expect(html).toContain("Type a number above 0 and up to 10000.");
    expect(html).toContain("Type a number, for example 2000.");
    expect(html.match(/aria-invalid="true"/g)).toHaveLength(2);
    expect(html).toMatch(/aria-describedby="[^"]*-error"/);
    const es = render("es", createElement(ValueFields, { prefix: "all_", visible: all, values: {}, onChange: () => undefined, errors: { all_proteinG: "range" } }));
    expect(es).toContain("Escribe un número mayor que 0 y de hasta 500.");
  });
});

describe("edit and remove of a saved row", () => {
  const actions = (editable: boolean) =>
    render("en", createElement(TargetRowActions, { id: "00000000-0000-4000-8000-000000000001", rowLabel: "Saturday", dateLabel: "Nov 15, 2026", editable, visible: all, initial: { kcal: "2500" } }));

  it("offers edit only on a row that can still be edited, and remove always, as 44 px text links", () => {
    const open = actions(true);
    const past = actions(false);
    expect(open).toContain('aria-label="Edit Saturday, from Nov 15, 2026"');
    expect(past).not.toContain("Edit Saturday");
    for (const html of [open, past]) {
      expect(html).toContain('aria-label="Remove Saturday, from Nov 15, 2026"');
      expect(html).not.toMatch(/text-danger|border-danger|bg-danger/);
      expect(html.match(/<button\b/g)?.every((tag) => tag.length > 0)).toBe(true);
      expect(html).toContain("min-h-11");
    }
  });

  it("asks nothing until a tap: the question and the confirm are not in the first draw", () => {
    const html = actions(true);
    expect(html).not.toContain("Remove this row of targets?");
    expect(html).not.toContain("<form");
  });
});

describe("the slot of the low target note (pilot gate, owner decision 7)", () => {
  const note = (props: Record<string, unknown>) => render("en", createElement(LowTargetNote, { kcal: 500, ...props } as never));

  it("draws nothing by default, whatever the value is", () => {
    expect(note({})).toBe("");
    expect(note({ kcal: 1 })).toBe("");
    expect(note({ kcal: null })).toBe("");
  });

  it("draws nothing without the reviewed text, even when the gate is open", () => {
    expect(note({ enabled: true, threshold: 1000 })).toBe("");
  });

  it("draws nothing without a threshold, and nothing for a value at or above it", () => {
    expect(note({ enabled: true, threshold: null, children: "Text" })).toBe("");
    expect(note({ enabled: true, threshold: 1000, kcal: 1000, children: "Text" })).toBe("");
    expect(note({ enabled: false, threshold: 1000, children: "Text" })).toBe("");
  });

  it("draws the reviewed text as a plain note only when the switch, the threshold and the text all exist", () => {
    const html = note({ enabled: true, threshold: 1000, children: "Reviewed text" });
    expect(html).toContain("Reviewed text");
    expect(html).toContain('role="note"');
    expect(html).not.toMatch(/danger|red-|alert/);
  });
});
