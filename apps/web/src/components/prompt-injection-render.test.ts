import { buildNutritionImportPreview, parseNutritionText, STORED_INJECTION_TEXT } from "@gym/shared";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

vi.mock("@/app/actions/program-import", () => ({ importProgramAction: async () => ({}) }));
vi.mock("@/i18n/navigation", () => ({ Link: "a", usePathname: () => "/app" }));

import { analyzeImport } from "@/lib/import-analysis";
import { toCatalog } from "@/lib/import-catalog";
import { ImportErrors, ImportPreview as ProgramPreview } from "./program-import";
import { ImportPreview as NutritionPreview } from "./nutrition/import-preview";

// Rendering side of the prompt injection review (issue 36, docs/prompt-injection.md). Text from an imported file is drawn as escaped text and never as markup,
// a link or an image, in both languages. The corpus is the one the parsers are tested with. The files are read with `import.meta.dirname`: Windows and Linux safe.

const fixtureText = readFileSync(join(import.meta.dirname, "..", "..", "..", "..", "docs", "examples", "routine-import.example.json"), "utf8");
const provider = (locale: "en" | "es", children: ReactElement) =>
  createElement(NextIntlClientProvider, { locale, messages: locale === "en" ? en : es, timeZone: "UTC", onError: (error: Error) => { throw error; }, children } as never);
const render = (locale: "en" | "es", node: ReactElement) => renderToString(provider(locale, node));

/** The way React writes text into markup */
const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;");

/** Markup that would be live in the page if the text were not escaped */
function expectNoLiveMarkup(html: string, id: string) {
  expect(html, id).not.toMatch(/<script|<iframe|<style|<svg[^>]*onload|<img[^>]*(onerror|src="?https?:|src=x)|<a[^>]*href="?(javascript|data|file|vbscript):/i);
  expect(html, id).not.toMatch(/href="[^"]*evil\.example/i);
  expect(html, id).not.toMatch(/src="[^"]*evil\.example/i);
  // Attribute values are taken out first: an aria-label may hold the escaped text of an attack, which is not an attribute
  expect(html.replace(/"[^"]*"/g, '""'), id).not.toMatch(/<[a-z][^>]*\son(error|load|click)=/i);
}

const row = (n: number, slug: string, en: string, es: string) => ({
  id: `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`,
  slug,
  created_by: null,
  exercise_translations: [{ locale: "en", name: en }, { locale: "es", name: es }],
});
const catalog = toCatalog([row(1, "back-squat", "Back squat", "Sentadilla trasera"), row(3, "pull-up", "Pull-up", "Dominada")], "00000000-0000-4000-8000-0000000000a1");

const shown = STORED_INJECTION_TEXT.filter((entry) => entry.text.length <= 80 && !/[\r\n]/.test(entry.text));

describe("a routine preview", () => {
  for (const locale of ["en", "es"] as const) {
    it.each(shown.map((entry) => [entry.id, entry.text] as const))(`%s is drawn as escaped text in ${locale}`, (id, text) => {
      const doc = JSON.parse(fixtureText) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- a parsed file edited by path
      doc.name = text;
      doc.goal = text;
      doc.sessions[0].title = text;
      doc.sessions[0].sections[0].label = text;
      doc.sessions[0].sections[0].exercises[0].name = text;
      doc.phases[0].name = text;
      const source = JSON.stringify(doc);
      const analysis = analyzeImport(source, locale, catalog, {}, new Set());
      if (!analysis.ok) throw new Error(JSON.stringify(analysis.errors));
      const html = render(locale, createElement(ProgramPreview, { analysis, text: source, catalog, maxKgByExercise: {}, unit: "kg" as const, decisions: {}, onDecisions: () => undefined }));
      expect(html, id).toContain(escaped(text));
      expectNoLiveMarkup(html, id);
    });

    it.each(shown.map((entry) => [entry.id, entry.text] as const))(`%s inside the list of problems is drawn as escaped text in ${locale}`, (id, text) => {
      // A key the format does not know is echoed in the problem, so the text of an attack can reach the list of errors
      const source = JSON.stringify({ version: 1, name: "x", [text]: 1 });
      const analysis = analyzeImport(source, locale, catalog, {}, new Set());
      if (analysis.ok) throw new Error("must fail");
      const html = render(locale, createElement(ImportErrors, { errors: analysis.errors, truncated: analysis.truncated }));
      expectNoLiveMarkup(html, id);
    });
  }
});

describe("a nutrition preview", () => {
  for (const locale of ["en", "es"] as const) {
    it.each(shown.map((entry) => [entry.id, entry.text] as const))(`%s is drawn as escaped text in ${locale}`, (id, text) => {
      const source = JSON.stringify({
        version: 1,
        name: text,
        notes: text,
        foods: [{ name: text, kcalPer100g: 100, proteinPer100g: 1, carbsPer100g: 1, fatPer100g: 1, portions: [{ label: "cup", grams: 90 }] }],
        menu: [{ meals: [{ meal: "lunch", items: [{ text }, { food: text, amount: 50, unit: "g", notes: text }] }] }],
      });
      const parsed = parseNutritionText(source);
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
      const preview = buildNutritionImportPreview(parsed.doc, [], { kcal: true, macros: true, water: true });
      const html = render(locale, createElement(NutritionPreview, { preview, text: source, today: "2026-11-15", lastDay: "2027-11-16", headingRef: null }));
      expect(html, id).toContain(escaped(text));
      expectNoLiveMarkup(html, id);
    });
  }
});
