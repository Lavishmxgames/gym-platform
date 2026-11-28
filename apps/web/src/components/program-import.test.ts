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
        expect(html).toContain("* group: A | rounds: 3 | rest: 90 s");
        expect(html).toContain(locale === "en" ? "Supersets, trisets and circuits" : "Superseries, triseries y circuitos");
        expect(html).not.toContain(locale === "en" ? "Not supported yet: supersets" : "Todavía no se soportan las superseries");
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

describe("a line whose measure comes from the exercise (ADR 0028)", () => {
  const sprintCatalog = toCatalog([{ ...row(9, "sprint-30m", "Sprint 30 m", "Sprint 30 m"), default_measure: "meters", default_load_rule: "sled" }], user);
  const file = (line: object) =>
    JSON.stringify({
      version: 1, name: "Old file", weeks: 1, phases: [], progressions: { p: [{ sets: 4, reps: 1, rpe: 7 }] },
      sessions: [{ weekday: 1, title: "Day", kind: "gym", sections: [{ label: "Main", kind: "sprint", exercises: [line] }] }],
    });
  const analysed = (text: string, locale: "en" | "es") => {
    const analysis = analyzeImport(text, locale, sprintCatalog, {}, new Set());
    if (!analysis.ok) throw new Error(JSON.stringify(analysis.errors));
    return analysis;
  };
  const view = (locale: "en" | "es", text: string) =>
    render(locale, createElement(ImportPreview, { analysis: analysed(text, locale), text, catalog: sprintCatalog, maxKgByExercise: {}, unit: "kg" as const, decisions: {}, onDecisions: () => undefined }));

  it("says so in both languages, so reps: 1 is not read as one repetition by mistake", () => {
    const text = file({ exercise: "sprint-30m", loadType: "rpe", progression: "p" });
    expect(view("en", text)).toContain("Counted in Meters: taken from the exercise, the file does not say it");
    expect(view("en", text)).toContain("Load read as Sled load: taken from the exercise");
    expect(view("es", text)).toContain("Se cuenta en Metros: viene del ejercicio, el archivo no lo dice");
  });

  it("shows no note when the file says the measure and the load rule", () => {
    const html = view("en", file({ exercise: "sprint-30m", loadType: "rpe", measure: "meters", loadRule: "sled", progression: "p" }));
    expect(html).not.toContain("taken from the exercise");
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

describe("the preview of a routine with groups of exercises done back to back (issue 146)", () => {
  const text = `# Groups preview

weeks: 2

## Monday: Legs

### Strength

kind: strength

* \`back-squat\` | 3 x 5 @ 70%
* group: A | rounds: 3 | rest: 90 s
* Dumbbell row | 3 x 8-10 | group: A
* Push-up | 3 x 12 | group: A
* group: B | rounds: 2
* Easy bike | text: 2 min | group: B
* Ankle mobility | text: 1 min | group: B
* Hip circles | text: 1 min | group: B
`;
  const json = JSON.stringify({
    version: 1,
    name: "Groups preview",
    weeks: 2,
    sessions: [
      {
        weekday: 1,
        title: "Legs",
        sections: [
          {
            label: "Strength",
            kind: "strength",
            groups: [{ label: "A", rounds: 3, restSeconds: 90 }, { label: "B", rounds: 2 }],
            exercises: [
              { exercise: "back-squat", loadType: "percent_1rm", fixed: { sets: 3, reps: 5, percent1rm: 70 } },
              { name: "Dumbbell row", fixed: { sets: 3, reps: [8, 10] }, group: "A" },
              { name: "Push-up", fixed: { sets: 3, reps: 12 }, group: "A" },
              { name: "Easy bike", fixed: { text: "2 min" }, group: "B" },
              { name: "Ankle mobility", fixed: { text: "1 min" }, group: "B" },
              { name: "Hip circles", fixed: { text: "1 min" }, group: "B" },
            ],
          },
        ],
      },
    ],
    progressions: {},
  });
  const draw = (source: string, locale: "en" | "es" = "en") =>
    render(locale, createElement(ImportPreview, { analysis: analysisOf(source, locale), text: source, catalog, maxKgByExercise: { [catalog[0]!.id]: 140 }, unit: "kg" as const, decisions: {}, onDecisions: () => undefined }));
  const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

  it("shows the group, its rounds and rest, and each exercise with its number, from the markdown lines", () => {
    const html = draw(text);
    const words = plain(html);
    expect(words).toContain("Superset A, 3 rounds, rest 90 s");
    expect(words).toContain("Triset B, 2 rounds");
    expect(words).not.toContain("Triset B, 2 rounds, rest");
    for (const tag of ["A1", "A2", "B1", "B2", "B3"]) expect(words).toContain(tag);
    const frame = html.slice(html.indexOf('aria-label="Superset A'));
    expect(frame.indexOf("Dumbbell row")).toBeLessThan(frame.indexOf("Push-up"));
    // The plain line stays outside the frames
    expect(html.indexOf("Back squat")).toBeLessThan(html.indexOf('aria-label="Superset A'));
  });

  it("shows the same from the JSON groups, in Spanish too", () => {
    expect(plain(draw(json))).toContain("Superset A, 3 rounds, rest 90 s");
    const es = plain(draw(json, "es"));
    expect(es).toContain("Biserie A, 3 rondas, descanso 90 s");
    expect(es).toContain("Triserie B, 2 rondas");
  });

  it("shows nothing of groups for a file without them, and no inline style", () => {
    const html = draw(fixtureMarkdown.replace(/\* group: [AB] \|[^\n]*\n/g, "").replace(/ \| group: [AB]/g, ""));
    expect(html).not.toContain('aria-label="Superset');
    expect(html).not.toMatch(/\sstyle=/);
  });
});

describe("a line of the file with no weight (issue 315)", () => {
  const loadCatalog = toCatalog(
    [
      { ...row(1, "leg-press", "Leg press", "Prensa de piernas"), equipment: "machine", default_bar_id: null },
      { ...row(2, "pull-up", "Pull-up", "Dominada"), equipment: "bodyweight", default_bar_id: null, default_load_rule: "added_to_bodyweight" },
    ],
    user,
  );
  const text = JSON.stringify({
    version: 1, name: "No load", weeks: 1, phases: [], progressions: {},
    sessions: [{ weekday: 1, title: "Day", kind: "gym", sections: [{ label: "Main", kind: "strength", exercises: [{ exercise: "leg-press", fixed: { sets: 4, reps: 10 } }, { exercise: "pull-up", fixed: { sets: 3, reps: 8 } }] }] }],
  });

  it.each([["en", "4 sets of 10", "3 sets of 8 · bodyweight"], ["es", "4 series de 10", "3 series de 8 · peso corporal"]] as const)("is previewed with no load, and a bodyweight exercise as before (%s)", (locale, press, pull) => {
    const analysis = analyzeImport(text, locale, loadCatalog, {}, new Set());
    if (!analysis.ok) throw new Error(JSON.stringify(analysis.errors));
    for (const unit of ["kg", null] as const) {
      const html = render(locale, createElement(ImportPreview, { analysis, text, catalog: loadCatalog, maxKgByExercise: {}, unit, decisions: {}, onDecisions: () => undefined }));
      const plain = html.replace(/<!-- -->/g, "");
      expect(plain).toContain(`> · ${press}</span>`);
      // Without a unit the preview words no load at all, for any line
      if (unit === "kg") expect(plain).toContain(`> · ${pull}</span>`);
    }
  });
});
