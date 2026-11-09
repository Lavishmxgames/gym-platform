import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

vi.mock("@/app/actions/program-import", () => ({ importProgramAction: async () => ({}) }));
vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

import { analyzeImport } from "@/lib/import-analysis";
import { toCatalog } from "@/lib/import-catalog";
import { parseRoutineText, ROUTINE_FORMAT_EXAMPLE, ROUTINE_FORMAT_EXAMPLE_MARKDOWN } from "@gym/shared";
import { ImportConfirm, ImportErrors, ImportPreview, ProgramImport, PromptPanel } from "./program-import";

// The import screen, rendered with the real es and en messages. A missing key throws, and every piece of the file that reaches
// the page is checked to come out as escaped text.

// A parsed JSON file that a test edits by path, so its shape is deliberately loose
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

const fixtureText = readFileSync(join(import.meta.dirname, "..", "..", "..", "..", "docs", "examples", "routine-import.example.json"), "utf8");
const fixtureMarkdown = readFileSync(join(import.meta.dirname, "..", "..", "..", "..", "docs", "examples", "routine-import.example.md"), "utf8");
const user = "00000000-0000-4000-8000-0000000000a1";
const row = (n: number, slug: string, en: string, es: string) => ({
  id: `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`,
  slug,
  created_by: null,
  exercise_translations: [{ locale: "en", name: en }, { locale: "es", name: es }],
});
const catalog = toCatalog(
  [row(1, "back-squat", "Back squat", "Sentadilla trasera"), row(2, "trap-bar-deadlift", "Trap bar deadlift", "Peso muerto hexagonal"), row(3, "pull-up", "Pull-up", "Dominada")],
  user,
);

const provider = (locale: "en" | "es", children: unknown) =>
  createElement(NextIntlClientProvider, {
    locale,
    messages: locale === "en" ? en : es,
    timeZone: "UTC",
    onError: (error: Error) => {
      throw error;
    },
    children,
  } as never);
const render = (locale: "en" | "es", node: unknown) => renderToString(provider(locale, node));

const analysisOf = (text: string, locale: "en" | "es" = "en", decisions = {}) => {
  const analysis = analyzeImport(text, locale, catalog, decisions, new Set());
  if (!analysis.ok) throw new Error(JSON.stringify(analysis.errors));
  return analysis;
};

describe("the first screen", () => {
  for (const locale of ["en", "es"] as const) {
    describe(locale, () => {
      const html = render(locale, createElement(ProgramImport, { catalog, maxKgByExercise: {}, unit: "kg" }));

      it("has a labelled file field, a labelled text area and a check button", () => {
        expect(html).toMatch(/<label[^>]*for="[^"]+"[^>]*>(File \(\.json, \.md or \.markdown\)|Archivo \(\.json, \.md o \.markdown\))<\/label>/);
        expect(html).toMatch(/<input[^>]*type="file"[^>]*accept="\.json,\.md,\.markdown,application\/json,text\/markdown,text\/plain"/);
        expect(html).toMatch(/<label[^>]*>(Or paste the text here, markdown or JSON|O pega el texto aquí, markdown o JSON)<\/label>/);
        expect(html).toMatch(/<textarea[^>]*aria-describedby="[^"]+"/);
        expect(html).toContain(locale === "en" ? "Check the file" : "Revisar el archivo");
      });

      it("says that the file is read on the device and that nothing in it is run", () => {
        expect(html).toContain(locale === "en" ? "It is read on this device" : "Se lee en este dispositivo");
        expect(html).toContain(locale === "en" ? "Nothing in it is run" : "Nada de lo que contiene se ejecuta");
        expect(html).toContain(locale === "en" ? "Either one is fine" : "Sirve cualquiera de los dos");
      });

      it("shows the example prompt for Claude with the format and the example, in the language of the person", () => {
        expect(html).toContain(locale === "en" ? "Ask Claude to write it for you" : "Pídele a Claude que la escriba por ti");
        expect(html).toContain(locale === "en" ? "Reply with only the markdown" : "Responde solo con el markdown");
        expect(html).toContain("# Example block");
        expect(html).toContain("| Strength | strength | 1-3 |");
        expect(html).toContain("bar: ");
        expect(html).toContain(locale === "en" ? "Not supported yet: supersets (group:)" : "Todavía no se soportan las superseries (group:)");
        expect(html).toContain(locale === "en" ? "Copy the text" : "Copiar el texto");
      });

      it("shows nothing about a preview or a save before a file is checked", () => {
        expect(html).not.toContain(locale === "en" ? "What will be created" : "Lo que se va a crear");
        expect(html).not.toMatch(/type="submit"/);
      });
    });
  }
});

describe("the prompt", () => {
  it("is a read only text that holds the example, so the answer has the right shape", () => {
    const html = render("en", createElement(PromptPanel));
    expect(html).toMatch(/<textarea[^>]*readonly/i);
    expect(html).toContain("weeks: 4");
  });

  it("holds an example that is valid, and the same routine as the JSON example", () => {
    const html = render("en", createElement(PromptPanel));
    // The text of the example in the page is the example that the test checks
    expect(html).toContain("* Back squat | table squat | equipment: Barbell | bar: 20 | cue: Hips below the knees");
    const outcome = parseRoutineText(ROUTINE_FORMAT_EXAMPLE_MARKDOWN, "en");
    expect(outcome.ok).toBe(true);
    expect(outcome).toEqual(parseRoutineText(ROUTINE_FORMAT_EXAMPLE, "en"));
  });

  it("is valid in the analysis of the screen, without problems or unknown exercises other than names", () => {
    const analysis = analyzeImport(ROUTINE_FORMAT_EXAMPLE_MARKDOWN, "es", catalog, {}, new Set());
    expect(analysis.ok).toBe(true);
  });
});

describe("a markdown file", () => {
  it("shows the same preview as the JSON file, from the same model", () => {
    const fromMarkdown = analysisOf(fixtureMarkdown);
    const fromJson = analysisOf(fixtureText);
    expect(fromMarkdown.doc).toEqual(fromJson.doc);
    expect(fromMarkdown.plan).toEqual(fromJson.plan);
    expect(fromMarkdown.preview).toEqual(fromJson.preview);
    const html = render("en", createElement(ImportPreview, { analysis: fromMarkdown, text: fixtureMarkdown, catalog, maxKgByExercise: {}, unit: "kg" as const, decisions: {}, onDecisions: () => undefined }));
    expect(html).toContain("Fictional 13 week block");
  });

  it("lists problems with the line of the markdown, escaped, in both languages", () => {
    const hostile = ["# <img src=x onerror=alert(1)>", "", "weeks: 2", "", "<script>alert(1)</script>", "", "## Notes <b>x</b>"].join("\n");
    for (const locale of ["en", "es"] as const) {
      const outcome = analyzeImport(hostile, locale, catalog, {}, new Set());
      if (outcome.ok) throw new Error("must fail");
      const html = render(locale, createElement(ImportErrors, { errors: outcome.errors, truncated: outcome.truncated }));
      expect(html).toMatch(locale === "en" ? /Line 5/ : /Línea 5/);
      expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
      expect(html).not.toContain("<script>");
      expect(html).not.toMatch(/<img|<b>/);
    }
  });

  it("keeps html and links in the text of a cue as plain text on the page", () => {
    const text = fixtureMarkdown.replace("Explosive and rested. If the height drops, stop.", "<script>alert(1)</script> [x](javascript:alert(1))");
    const html = render("en", createElement(ImportPreview, { analysis: analysisOf(text), text, catalog, maxKgByExercise: {}, unit: "kg" as const, decisions: {}, onDecisions: () => undefined }));
    expect(html).not.toContain("<script>");
    expect(html).not.toMatch(/href="javascript/);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});

describe("a file with problems", () => {
  const hostile = JSON.stringify({ version: 1, "<script>alert(1)</script>": 1, name: "<img src=x onerror=alert(1)>" });
  const outcome = analyzeImport(hostile, "en", catalog, {}, new Set());

  it("lists each problem with its line and its place, escaped", () => {
    if (outcome.ok) throw new Error("must fail");
    const html = render("en", createElement(ImportErrors, { errors: outcome.errors, truncated: 0 }));
    expect(html).toContain("The file has problems");
    expect(html).toMatch(/Line \d+/);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).not.toMatch(/<img/);
    expect(html).toContain('role="alert"');
  });

  it("is written in Spanish for a Spanish speaking person", () => {
    const spanish = analyzeImport(hostile, "es", catalog, {}, new Set());
    if (spanish.ok) throw new Error("must fail");
    const html = render("es", createElement(ImportErrors, { errors: spanish.errors, truncated: 3 }));
    expect(html).toContain("El archivo tiene problemas");
    expect(html).toMatch(/Línea \d+/);
    expect(html).toContain("Campo desconocido");
    expect(html).toContain("Y 3 más");
  });
});

describe("the preview", () => {
  const props = (text: string, locale: "en" | "es" = "en", decisions = {}) => ({
    analysis: analysisOf(text, locale, decisions),
    text,
    catalog,
    maxKgByExercise: { [catalog[0]!.id]: 140 },
    unit: "kg" as const,
    decisions,
    onDecisions: () => undefined,
  });

  for (const locale of ["en", "es"] as const) {
    it(`summarises what will be created, as a draft (${locale})`, () => {
      const html = render(locale, createElement(ImportPreview, props(fixtureText, locale)));
      expect(html).toContain(locale === "en" ? "13 weeks, 87 sessions and" : "13 semanas, 87 sesiones y");
      expect(html).toContain(locale === "en" ? "It is saved as a draft" : "Se guarda como borrador");
      expect(html).toContain("Fictional 13 week block");
      expect(html).toContain("Foundation");
    });

    it(`shows the week with the load from the recorded 1RM and the cue (${locale})`, () => {
      const html = render(locale, createElement(ImportPreview, props(fixtureText, locale)));
      expect(html).toContain(locale === "en" ? "65% of 1RM, 90 kg" : "65% del 1RM, 90 kg");
      expect(html).toContain("Bar over the mid foot. Hips below the knees.");
      expect(html).toContain("Jan 6-12");
      expect(html).toContain(locale === "en" ? "Running target: 18 km" : "Meta de carrera: 18 km");
    });

    it(`warns about a missing 1RM and lists the exercises that are not in the library (${locale})`, () => {
      const html = render(locale, createElement(ImportPreview, props(fixtureText, locale)));
      expect(html).toContain(locale === "en" ? "There is no recorded 1RM for" : "No hay un 1RM registrado para");
      expect(html).toContain("trap-bar-deadlift");
      expect(html).toContain(locale === "en" ? "Exercises that are not in the library" : "Ejercicios que no están en la biblioteca");
      expect(html).toContain("Mobility flow");
      expect(html).toContain(locale === "en" ? "Create all that are missing as my own exercises" : "Crear todos los que faltan como ejercicios propios");
      expect(html).toMatch(/<option value="create">/);
    });
  }

  it("never suggests a match by itself: every unknown exercise starts without an answer", () => {
    const html = render("en", createElement(ImportPreview, props(fixtureText)));
    const selected = html.match(/<option[^>]*selected[^>]*>/g) ?? [];
    // The only selected options are the empty answers and the week picker
    expect(selected.filter((option) => !/value=""/.test(option) && !/value="1"/.test(option))).toEqual([]);
  });

  it("escapes every piece of the file: name, goal, notes, labels, cues, units, equipment and exercise names", () => {
    const evil = (what: string) => `<script>alert('${what}')</script>`;
    const doc = JSON.parse(fixtureText) as Doc;
    doc.name = evil("name");
    doc.goal = evil("goal");
    doc.weekLabels[0] = evil("label");
    doc.weekNotes[0] = evil("note");
    doc.phases[0].name = evil("phase");
    doc.sessions[0].title = evil("title");
    doc.sessions[0].sections[0].label = evil("block");
    doc.sessions[0].sections[2].exercises[0].cue = evil("cue");
    doc.sessions[0].sections[2].exercises[0].equipment = evil("equipment");
    doc.sessions[0].sections[2].exercises[1].unit = evil("unit");
    doc.sessions[0].sections[0].exercises[0].name = evil("exercise");
    doc.sessions[0].sections[0].exercises[0].fixed.text = evil("text");
    const text = JSON.stringify(doc);
    const html = render("en", createElement(ImportPreview, props(text)));
    expect(html).not.toMatch(/<script/i);
    for (const what of ["name", "goal", "label", "note", "phase", "title", "block", "cue", "equipment", "unit", "exercise", "text"]) {
      expect(html, what).toContain(`&lt;script&gt;alert(&#x27;${what}&#x27;)&lt;/script&gt;`);
    }
  });

  it("does not render markup from a link or an image in the text", () => {
    const doc = JSON.parse(fixtureText) as Doc;
    doc.sessions[0].sections[2].exercises[0].cue = '<a href="javascript:alert(1)">click</a> <img src=x onerror=alert(1)>';
    const html = render("en", createElement(ImportPreview, props(JSON.stringify(doc))));
    expect(html).not.toMatch(/<a [^>]*href="javascript/i);
    expect(html).not.toMatch(/<img/i);
  });
});

describe("a long list of unknown exercises", () => {
  const analysis = analysisOf(fixtureText);
  const html = render("en", createElement(ImportPreview, { analysis, text: fixtureText, catalog, maxKgByExercise: {}, unit: "kg" as const, decisions: {}, onDecisions: () => undefined }));

  it("lists 20 at a time and says how many there are", () => {
    expect(analysis.unknown.length).toBeGreaterThan(20);
    expect(html).toContain(`Showing 20 of ${analysis.unknown.length} exercises`);
    expect(html).toMatch(/Show \d+ more/);
    expect((html.match(/What should /g) ?? []).length).toBe(20);
  });

  it("does not put the whole library in every select, only the suggestions, until the person asks", () => {
    expect(html).not.toContain('label="Library"');
    expect(html).toMatch(/aria-label="Choose from the whole library for [^"]+"/);
  });
});

describe("a library read that hit its limit", () => {
  it("blocks the check with an explicit message", () => {
    const html = render("en", createElement(ProgramImport, { catalog, maxKgByExercise: {}, unit: "kg", catalogComplete: false }));
    expect(html).toContain("too large to compare safely");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Check the file/);
  });
});

describe("invisible characters in what is shown", () => {
  it("are removed from the place of a problem and from a message", () => {
    const sneaky = JSON.stringify({ version: 1, ["bad‮key​"]: 1 });
    const outcome = analyzeImport(sneaky, "en", catalog, {}, new Set());
    if (outcome.ok) throw new Error("must fail");
    const html = render("en", createElement(ImportErrors, { errors: outcome.errors, truncated: 0 }));
    expect(html).toContain("Unknown field: badkey");
    expect(html).not.toMatch(new RegExp("[\u202e\u200b]"));
  });
});

describe("the confirmation", () => {
  const confirm = (locale: "en" | "es", left: number, decisions = {}) => render(locale, createElement(ImportConfirm, { text: '{"a":"<b>"}', decisions, left }));

  it("is a POST form with the file and the answers hidden, and one submit button that waits for the page to be ready", () => {
    const html = confirm("en", 0, { k: { action: "create" } });
    const form = html.match(/<form[^>]*>/)?.[0] ?? "";
    expect(form).toMatch(/method="post"/i);
    expect(form).not.toMatch(/\saction=/i);
    expect(html).toMatch(/<input[^>]*type="hidden"[^>]*name="file"[^>]*value="\{&quot;a&quot;:&quot;&lt;b&gt;&quot;\}"/);
    expect(html).toMatch(/<input[^>]*type="hidden"[^>]*name="decisions"/);
    const submits = html.match(/<button[^>]*type="submit"[^>]*>/g) ?? [];
    expect(submits).toHaveLength(1);
    expect(submits[0]).toMatch(/disabled/);
    expect(html).not.toMatch(/name="(user_id|userId|status|origin|owner)"/);
  });

  it("says what is missing while an exercise has no answer", () => {
    expect(confirm("en", 3)).toContain("3 exercises still need an answer");
    expect(confirm("es", 3)).toContain("3 ejercicios aún necesitan una respuesta");
    expect(confirm("en", 0)).not.toContain("still need an answer");
  });
});
