import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkExerciseGroups, GROUP_MAX_LINES, groupKind, type PlannedGroup } from "./program-groups";
import { programPlanPayload, programPlanSchema } from "./program";
import type { ProgramImport } from "./program-import";
import { expandParsedImport } from "./program-import";
import { ROUTINE_FORMAT_EXAMPLE, ROUTINE_FORMAT_EXAMPLE_MARKDOWN } from "./program-import-example";
import { markdownIssueMessages, markdownMessages } from "./program-import-markdown-messages";
import { importMessages, parseRoutineText, type ParseOutcome } from "./program-import-parse";

// Groups of exercises done back to back: biseries, triseries and circuits (issue 146, ADR 0022). The importer accepts them in JSON
// and in markdown, both read to the same model, and every mistake has its line in Spanish and in English. Everything here is
// made up: no data of a real person.

const docs = join(import.meta.dirname, "..", "..", "..", "docs", "examples");
const fixtureJson = readFileSync(join(docs, "routine-import.example.json"), "utf8");
const fixtureMd = readFileSync(join(docs, "routine-import.example.md"), "utf8");

const okDoc = (outcome: ParseOutcome): ProgramImport => {
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.errors));
  return outcome.doc;
};
const errorsOf = (text: string, locale: "es" | "en" = "en") => {
  const outcome = parseRoutineText(text, locale);
  return outcome.ok ? [] : outcome.errors;
};

/** A markdown routine of one day and one block, with the given lines in the block */
const md = (block: string, extra = "") => `# Groups test\n\nweeks: 2\n\n## Monday: Legs\n\n### Strength\n\nkind: strength\n\n${block}\n${extra}`;
const table = (rows: string) => `\n## Progressions\n\n### rows\n\n| week | sets | reps |\n| --- | --- | --- |\n${rows}\n`;
const lineOfText = (text: string, needle: string) => text.split("\n").findIndex((row) => row.includes(needle)) + 1;

const SUPERSET = `* group: A | rounds: 3 | rest: 90 s
* Dumbbell row | 3 x 8-10 | per side | group: A
* Push-up | 3 x 12 | group: A`;

describe("the name of a group is derived from its size", () => {
  it("is a biserie for two, a triserie for three and a circuit for more, and nothing below two", () => {
    expect([0, 1, 2, 3, 4, 10].map(groupKind)).toEqual([null, null, "biset", "triset", "circuit", "circuit"]);
  });
});

describe("the fictional fixture with supersets", () => {
  it("reads to the same model in JSON and in markdown, and expands to the same plan", () => {
    const fromJson = okDoc(parseRoutineText(fixtureJson, "en"));
    const fromMd = okDoc(parseRoutineText(fixtureMd, "en"));
    expect(fromMd).toEqual(fromJson);
    expect(expandParsedImport(fromMd)).toEqual(expandParsedImport(fromJson));
  });

  it("holds a biserie and a triserie of free text on Friday, in the weeks the day is done", () => {
    const doc = okDoc(parseRoutineText(fixtureJson, "en"));
    const finisher = doc.sessions.find((session) => session.weekday === 5)!.sections.find((section) => section.label === "Finisher, 12 min")!;
    expect(finisher.groups).toEqual([{ label: "A", rounds: 3, restSeconds: 60 }, { label: "B", rounds: 2 }]);
    const week1 = expandParsedImport(doc).plan.weeks[0]!.workouts.find((workout) => workout.weekday === 5)!.sections.find((section) => section.label === "Finisher, 12 min")!;
    expect(week1.exercises.map((line) => [line.group?.label, line.group?.position, line.group?.rounds, line.group?.restSeconds, line.sets, line.restSeconds])).toEqual([
      ["A", 1, 3, 60, 3, null],
      ["A", 2, 3, 60, 3, null],
      ["B", 1, 2, null, null, null],
      ["B", 2, 2, null, null, null],
      ["B", 3, 2, null, null, null],
    ]);
    expect(week1.exercises.map((line) => line.position)).toEqual([1, 2, 3, 4, 5]);
  });

  it("is a plan the payload accepts, with the group fields the database function reads", () => {
    const { plan } = expandParsedImport(okDoc(parseRoutineText(fixtureMd, "es")));
    const keys = new Map<string, string>();
    const names = new Set<string>();
    for (const week of plan.weeks) for (const workout of week.workouts) for (const section of workout.sections) for (const line of section.exercises) names.add(line.slug);
    for (const name of names) keys.set(name, `id-${name}`);
    const payload = programPlanPayload(plan, keys);
    const lines = payload.weeks[0]!.workouts.flatMap((workout) => workout.sections).flatMap((section) => section.exercises);
    const grouped = lines.filter((line) => "group_label" in line);
    expect(grouped).toHaveLength(5);
    expect(grouped[0]).toMatchObject({ group_label: "A", group_position: 1, group_rounds: 3, group_rest_seconds: 60 });
    expect(grouped[2]).toMatchObject({ group_label: "B", group_position: 1, group_rounds: 2 });
    expect("group_rest_seconds" in grouped[2]!).toBe(false);
  });
});

describe("every file that was valid before stays valid and builds the same plan", () => {
  it("has no group in the plan of the example of the prompt before the superset block was added", () => {
    const plain = okDoc(parseRoutineText(md("* Row | 3 x 10 | rest: 90"), "en"));
    const { plan } = expandParsedImport(plain);
    expect(JSON.stringify(plan)).not.toContain("group");
    expect(plan.weeks[0]!.workouts[0]!.sections[0]!.exercises[0]).toMatchObject({ restSeconds: 90, sets: 3 });
  });

  it("builds a payload without any group key for a plan without groups", () => {
    const { plan } = expandParsedImport(okDoc(parseRoutineText(md("* Row | 3 x 10 | rest: 90"), "en")));
    const payload = programPlanPayload(plan, new Map([["name:row", "id-row"]]));
    expect(JSON.stringify(payload)).not.toContain("group");
  });

  it("still refuses a line with an unknown field, and `groups` is the only new field of a block", () => {
    const doc = JSON.parse(fixtureJson) as { sessions: { sections: Record<string, unknown>[] }[] };
    doc.sessions[0]!.sections[0]!.group = "A";
    expect(errorsOf(JSON.stringify(doc))[0]!.message).toMatch(/Unknown field: group/);
  });
});

describe("the prompt example", () => {
  it("has a superset in the JSON and in the markdown, and both read to the same model", () => {
    expect(ROUTINE_FORMAT_EXAMPLE).toContain('"groups"');
    expect(ROUTINE_FORMAT_EXAMPLE_MARKDOWN).toContain("* group: A | rounds: 3 | rest: 90 s");
    expect(parseRoutineText(ROUTINE_FORMAT_EXAMPLE_MARKDOWN, "en")).toEqual(parseRoutineText(ROUTINE_FORMAT_EXAMPLE, "en"));
    const doc = okDoc(parseRoutineText(ROUTINE_FORMAT_EXAMPLE_MARKDOWN, "en"));
    const lines = expandParsedImport(doc).plan.weeks[0]!.workouts[0]!.sections.find((section) => section.label === "Accessories")!.exercises;
    expect(lines.map((line) => `${line.group?.label}${line.group?.position}`)).toEqual(["A1", "A2"]);
  });
});

describe("markdown: a group is declared in the block and its exercises name it", () => {
  const rows = (text: string) => {
    const doc = okDoc(parseRoutineText(text, "en"));
    return expandParsedImport(doc).plan.weeks[0]!.workouts[0]!.sections[0]!.exercises;
  };

  it("reads a biserie, a triserie and a circuit, with the lines around them and the rest of each round", () => {
    const text = md(`* Warm lift | 2 x 5
* group: A | rounds: 3 | rest: 90 s
* Row | 3 x 8 | group: A
* Push-up | 3 x 12 | group: A
* Middle lift | 3 x 5
* group: B | rounds: 4 | rest: 2 min
* Curl | 4 x 10 | group: B
* Press | 4 x 10 | group: B
* Raise | 4 x 12 | group: B
* group: C | rounds: 2
* Lunge | 2 x 8 | group: C
* Plank | 2 x 30 s | group: C
* Squat | 2 x 8 | group: C
* Carry | 2 x 20 m | group: C
* Last lift | 1 x 5`);
    const lines = rows(text);
    expect(lines.map((line) => (line.group ? `${line.group.label}${line.group.position}` : "-"))).toEqual(["-", "A1", "A2", "-", "B1", "B2", "B3", "C1", "C2", "C3", "C4", "-"]);
    expect(lines[1]!.group).toEqual({ label: "A", position: 1, rounds: 3, restSeconds: 90 });
    expect(lines[4]!.group).toEqual({ label: "B", position: 1, rounds: 4, restSeconds: 120 });
    expect(lines[7]!.group).toEqual({ label: "C", position: 1, rounds: 2, restSeconds: null });
    expect(lines.map((line) => line.sets)).toEqual([2, 3, 3, 3, 4, 4, 4, 2, 2, 2, 2, 1]);
    expect(lines.every((line) => line.restSeconds === null)).toBe(true);
  });

  it("takes the Spanish names of the keys and a seconds or minutes rest", () => {
    const lines = rows(md(`* grupo: A | rondas: 3 | descanso: 75
* Row | 3 x 8 | grupo: A
* Push-up | 3 x 12 | grupo: A`));
    expect(lines[0]!.group).toEqual({ label: "A", position: 1, rounds: 3, restSeconds: 75 });
  });

  it("allows free text lines in a group, without sets", () => {
    const lines = rows(md(`* group: A | rounds: 2 | rest: 30
* Easy bike | text: 2 min | group: A
* Ankle mobility | text: 1 min | group: A`));
    expect(lines.map((line) => [line.sets, line.prescriptionText, line.group?.position])).toEqual([[null, "2 min", 1], [null, "1 min", 2]]);
  });

  it("reads a group whose lines take their sets from a table, as long as every week has a row with the rounds", () => {
    const text = md(`* group: A | rounds: 3\n* Row | table rows | group: A\n* Push-up | 3 x 12 | group: A`, table("| 1 | 3 | 8 |\n| 2 | 3 | 10 |"));
    expect(rows(text)[0]).toMatchObject({ sets: 3, repsMin: 8, group: { label: "A", position: 1 } });
  });

  it("means the same in JSON and in markdown", () => {
    const json = JSON.stringify({
      version: 1,
      name: "Groups test",
      weeks: 2,
      sessions: [
        {
          weekday: 1,
          title: "Legs",
          sections: [
            {
              label: "Strength",
              kind: "strength",
              groups: [{ label: "A", rounds: 3, restSeconds: 90 }],
              exercises: [
                { name: "Dumbbell row", fixed: { sets: 3, reps: [8, 10] }, perSide: true, group: "A" },
                { name: "Push-up", fixed: { sets: 3, reps: 12 }, group: "A" },
              ],
            },
          ],
        },
      ],
      progressions: {},
    });
    expect(parseRoutineText(md(SUPERSET), "en")).toEqual(parseRoutineText(json, "en"));
    expect(expandParsedImport(okDoc(parseRoutineText(md(SUPERSET), "es")))).toEqual(expandParsedImport(okDoc(parseRoutineText(json, "es"))));
  });

  it("builds the groups of the generic combined lines of a catalog: each part becomes a line of one group", () => {
    // The shape of the generic examples in packages/db/src/catalog/exercises-2026-11.ts (combinedLines), written here by hand
    const joined = [
      { line: "Easy bike + ankle mobility + hip circles", parts: ["Easy bike", "Ankle mobility", "Hip circles"] },
      { line: "Jump rope + leg swings + inchworm", parts: ["Jump rope", "Leg swings", "Inchworm"] },
      { line: "Push-ups and dips", parts: ["Push-ups", "Dips"] },
    ];
    for (const entry of joined) {
      const text = md(`* group: A | rounds: 2 | rest: 45 s\n${entry.parts.map((part) => `* ${part} | text: 1 min | group: A`).join("\n")}`);
      const lines = rows(text);
      expect(lines.map((line) => line.group?.position), entry.line).toEqual(entry.parts.map((_, i) => i + 1));
      expect(groupKind(lines.length), entry.line).toBe(entry.parts.length === 2 ? "biset" : "triset");
    }
  });
});

describe("markdown: mistakes come with the line, in Spanish and in English", () => {
  const cases: { name: string; text: string; needle: string; es: string; en: string }[] = [
    { name: "a group declared without rounds", text: md(`* group: A | rest: 90 s\n* Row | 3 x 8 | group: A\n* Push-up | 3 x 8 | group: A`), needle: "* group: A | rest", es: "necesita rounds: N", en: "needs rounds: N" },
    { name: "a lowercase label in the declaration", text: md(`* group: a | rounds: 3\n* Row | 3 x 8\n* Push-up | 3 x 8`), needle: "* group: a", es: "una sola letra mayúscula", en: "one capital letter" },
    { name: "a label of two letters in the declaration", text: md(`* group: AB | rounds: 3\n* Row | 3 x 8\n* Push-up | 3 x 8`), needle: "* group: AB", es: "una sola letra mayúscula", en: "one capital letter" },
    { name: "a label of two letters on an exercise", text: md(`* group: A | rounds: 3\n* Row | 3 x 8 | group: AB\n* Push-up | 3 x 8 | group: A`), needle: "* Row", es: "una sola letra mayúscula", en: "one capital letter" },
    { name: "an empty group on an exercise", text: md(`* group: A | rounds: 3\n* Row | 3 x 8 | group:\n* Push-up | 3 x 8 | group: A`), needle: "* Row", es: "no tiene valor", en: "has no value" },
    { name: "rounds that are not a number", text: md(`* group: A | rounds: many\n* Row | 3 x 8 | group: A\n* Push-up | 3 x 8 | group: A`), needle: "* group: A", es: "rounds debe ser un número entero de 1 a 100, se leyó many", en: "rounds must be a whole number from 1 to 100, read many" },
    { name: "rounds above the limit", text: md(`* group: A | rounds: 101\n* Row | 3 x 8 | group: A\n* Push-up | 3 x 8 | group: A`), needle: "* group: A", es: "de 1 a 100", en: "from 1 to 100" },
    { name: "rounds of zero", text: md(`* group: A | rounds: 0\n* Row | 3 x 8 | group: A\n* Push-up | 3 x 8 | group: A`), needle: "* group: A", es: "de 1 a 100", en: "from 1 to 100" },
    { name: "a part of the declaration that is not understood", text: md(`* group: A | rounds: 3 | tempo: slow\n* Row | 3 x 8 | group: A\n* Push-up | 3 x 8 | group: A`), needle: "* group: A", es: "No se entiende esta parte de la línea del grupo", en: "not understood" },
    { name: "a rest that is not a time", text: md(`* group: A | rounds: 3 | rest: soon\n* Row | 3 x 8 | group: A\n* Push-up | 3 x 8 | group: A`), needle: "* group: A", es: "segundos o minutos", en: "seconds or minutes" },
    { name: "rounds said twice", text: md(`* group: A | rounds: 3 | rounds: 4\n* Row | 3 x 8 | group: A\n* Push-up | 3 x 8 | group: A`), needle: "* group: A", es: "repetida", en: "repeated" },
    { name: "an exercise of a group that was never declared", text: md(`* Row | 3 x 8 | group: A\n* Push-up | 3 x 8 | group: A`), needle: "* Row", es: "El grupo A no está declarado en este bloque", en: "The group A is not declared in this block" },
    { name: "an exercise that names the group before it is declared (it is declared in another block)", text: md(`* Row | 3 x 8 | group: B\n* group: A | rounds: 3\n* Push-up | 3 x 8 | group: A\n* Curl | 3 x 8 | group: A`), needle: "* Row", es: "El grupo B no está declarado", en: "The group B is not declared" },
    { name: "a group with one exercise", text: md(`* group: A | rounds: 3\n* Row | 3 x 8 | group: A`), needle: "* group: A", es: "necesita al menos dos ejercicios con group: A y tiene 1", en: "needs at least two exercises with group: A and has 1" },
    { name: "a group with no exercise", text: md(`* group: A | rounds: 3\n* Row | 3 x 8`), needle: "* group: A", es: "tiene 0", en: "has 0" },
    { name: "a group declared twice", text: md(`* group: A | rounds: 3\n* group: A | rounds: 4\n* Row | 3 x 8 | group: A\n* Push-up | 3 x 8 | group: A`), needle: "rounds: 4", es: "declarado dos veces", en: "declared twice" },
    { name: "a loose exercise in the middle of a group", text: md(`* group: A | rounds: 3\n* Row | 3 x 8 | group: A\n* Squat | 3 x 8\n* Push-up | 3 x 8 | group: A`), needle: "* Squat", es: "deben ir seguidos", en: "must be one after another" },
    { name: "two groups mixed", text: md(`* group: A | rounds: 3\n* group: B | rounds: 3\n* Row | 3 x 8 | group: A\n* Curl | 3 x 8 | group: B\n* Push-up | 3 x 8 | group: A\n* Press | 3 x 8 | group: B`), needle: "* Curl", es: "deben ir seguidos", en: "must be one after another" },
    { name: "an exercise with its own rest inside a group", text: md(`* group: A | rounds: 3 | rest: 60\n* Row | 3 x 8 | rest: 90 | group: A\n* Push-up | 3 x 8 | group: A`), needle: "* Row", es: "no lleva rest", en: "has no rest" },
    { name: "sets that are not the rounds", text: md(`* group: A | rounds: 3\n* Row | 4 x 8 | group: A\n* Push-up | 3 x 8 | group: A`), needle: "* Row", es: "Las series de un ejercicio del grupo A son las rondas del grupo (3)", en: "The sets of an exercise in the group A are the rounds of the group (3)" },
    { name: "a group with more than ten exercises", text: md(`* group: A | rounds: 2\n${Array.from({ length: 11 }, (_, i) => `* Move ${i + 1} | 2 x 8 | group: A`).join("\n")}`), needle: "* Move 11", es: "más de 10 ejercicios", en: "more than 10 exercises" },
    { name: "a group declared outside a block", text: `# T\n\nweeks: 2\n\n* group: A | rounds: 3\n`, needle: "* group: A", es: "va dentro de un bloque", en: "goes inside a block" },
    { name: "a group on a line of a table", text: md(`* group: A | rounds: 3\n* Row | table rows | group: A\n* Push-up | 3 x 8 | group: A`, table("| 1 | 4 | 8 |\n| 2 | 3 | 8 |")), needle: "| 1 | 4 | 8 |", es: "son las rondas del grupo (3)", en: "are the rounds of the group (3)" },
    { name: "a week without a row in the table of a group line", text: md(`* group: A | rounds: 3\n* Row | table rows | group: A\n* Push-up | 3 x 8 | group: A`, table("| 1 | 3 | 8 |")), needle: "* Row", es: "no tiene fila en la semana 2", en: "no row in week 2" },
    { name: "a rest column in the table of a group line", text: md(`* group: A | rounds: 3\n* Row | table rows | group: A\n* Push-up | 3 x 8 | group: A`, `\n## Progressions\n\n### rows\n\n| week | sets | reps | rest |\n| --- | --- | --- | --- |\n| 1 | 3 | 8 | 90 |\n| 2 | 3 | 8 | 90 |\n`), needle: "| 1 | 3 | 8 | 90 |", es: "no lleva rest", en: "has no rest" },
  ];

  for (const entry of cases) {
    it(entry.name, () => {
      const line = lineOfText(entry.text, entry.needle);
      expect(line, "the needle is in the text").toBeGreaterThan(0);
      for (const locale of ["es", "en"] as const) {
        const errors = errorsOf(entry.text, locale);
        expect(errors.some((issue) => issue.line === line && issue.message.includes(entry[locale])), `${locale} ${JSON.stringify(errors)}`).toBe(true);
        for (const issue of errors) expect(issue.path).not.toMatch(/\[object|undefined/);
      }
    });
  }

  it("keeps the old reserved-key message gone: `group:` is no longer refused", () => {
    expect(parseRoutineText(md(SUPERSET), "en").ok).toBe(true);
    expect(Object.keys(markdownMessages.es)).not.toContain("superset");
  });

  it("has every new message in both languages with the same placeholders, and none names a JSON field", () => {
    const codes = ["group_label_bad", "group_label_twice", "group_undeclared", "group_too_small", "group_too_big", "group_not_consecutive", "group_line_skipped", "group_line_rest", "group_sets_differ"] as const;
    for (const code of codes) {
      expect(importMessages.es[code].match(/\{\w+\}/g)?.sort(), code).toEqual(importMessages.en[code].match(/\{\w+\}/g)?.sort());
    }
    for (const code of Object.keys(markdownIssueMessages.es) as (keyof typeof markdownIssueMessages.es)[]) {
      expect(markdownIssueMessages.es[code].match(/\{\w+\}/g)?.sort(), code).toEqual(markdownIssueMessages.en[code].match(/\{\w+\}/g)?.sort());
      expect(Object.keys(importMessages.es)).toContain(code);
    }
    for (const locale of ["es", "en"] as const) {
      for (const text of [...Object.values(markdownMessages[locale]), ...Object.values(markdownIssueMessages[locale])]) expect(text).not.toMatch(/restSeconds|groups\b|"group"/);
    }
  });
});

describe("JSON: the same rules, worded for the file", () => {
  type Section = { groups?: unknown[]; exercises: Record<string, unknown>[]; weeks?: number[] };
  const base = () => {
    const doc = JSON.parse(ROUTINE_FORMAT_EXAMPLE) as { sessions: { sections: Section[] }[]; progressions: Record<string, unknown[]> };
    return doc;
  };
  const accessories = (doc: ReturnType<typeof base>) => doc.sessions[0]!.sections.find((section) => (section as { label?: string }).label === "Accessories")!;
  const bad = (change: (section: Section, doc: ReturnType<typeof base>) => void, es: string, en: string) => {
    const doc = base();
    change(accessories(doc), doc);
    const text = JSON.stringify(doc, null, 2);
    expect(errorsOf(text, "es").map((issue) => issue.message).join(" | "), "es").toContain(es);
    expect(errorsOf(text, "en").map((issue) => issue.message).join(" | "), "en").toContain(en);
    for (const issue of errorsOf(text, "en")) expect(issue.line, "has a line").not.toBeNull();
  };

  it("accepts the example as it is", () => {
    expect(parseRoutineText(JSON.stringify(base()), "en").ok).toBe(true);
  });

  it("refuses a line that names a group the block does not declare", () => {
    bad((section) => (section.exercises[0]!.group = "B"), "El grupo B no está declarado en groups", "The group B is not declared in groups");
  });

  it("refuses a group declared twice, a declared group with fewer than two lines and a label that is not a capital letter", () => {
    bad((section) => section.groups!.push({ label: "A", rounds: 2 }), "declarado dos veces", "declared twice");
    bad((section) => delete section.exercises[1]!.group, "necesita al menos dos ejercicios y tiene 1", "needs at least two exercises and has 1");
    bad((section) => ((section.groups![0] as { label: string }).label = "a"), "una sola letra mayúscula", "one capital letter");
    bad((section) => (section.exercises[0]!.group = "AB"), "una sola letra mayúscula", "one capital letter");
    bad((section) => (section.exercises[0]!.group = 7), "Se esperaba texto", "Expected text");
  });

  it("refuses rounds and rest out of range, and unknown fields in a group", () => {
    bad((section) => ((section.groups![0] as { rounds: number }).rounds = 0), "El mínimo es 1", "The minimum is 1");
    bad((section) => ((section.groups![0] as { rounds: number }).rounds = 101), "El máximo es 100", "The maximum is 100");
    bad((section) => ((section.groups![0] as { restSeconds: number }).restSeconds = 7201), "El máximo es 7200", "The maximum is 7200");
    bad((section) => ((section.groups![0] as { restSeconds: number }).restSeconds = -1), "El mínimo es 0", "The minimum is 0");
    bad((section) => ((section.groups![0] as Record<string, unknown>).tempo = "slow"), "Campo desconocido: tempo", "Unknown field: tempo");
    bad((section) => delete (section.groups![0] as Record<string, unknown>).rounds, "Se esperaba número", "Expected a number");
  });

  it("refuses lines that are not one after another, with the line in the middle pointed at", () => {
    bad((section) => section.exercises.splice(1, 0, { name: "Squat", fixed: { sets: 3, reps: 8 } }), "deben ir seguidos", "must be one after another");
  });

  it("refuses a line in a group with a rest of its own, and sets that differ from the rounds", () => {
    bad((section) => ((section.exercises[0]!.fixed as Record<string, unknown>).restSeconds = 90), "no tiene descanso propio", "has no rest of its own");
    bad((section) => ((section.exercises[0]!.fixed as Record<string, unknown>).sets = 5), "son las rondas del grupo (3)", "are the rounds of the group (3)");
  });

  it("refuses a group with more than 10 lines and more groups than a block can hold", () => {
    bad((section) => {
      section.exercises = Array.from({ length: 11 }, (_, i) => ({ name: `Move ${i}`, fixed: { sets: 3, reps: 8 }, group: "A" }));
    }, "más de 10 ejercicios", "more than 10 exercises");
    bad((section) => {
      section.groups = Array.from({ length: 16 }, (_, i) => ({ label: String.fromCharCode(65 + i), rounds: 2 }));
    }, "Máximo 15 elementos", "At most 15 items");
  });

  it("refuses a group line that a progression table skips in a week of the block", () => {
    bad((section, doc) => {
      doc.progressions.rows = [{ sets: 3, reps: 8 }, null, { sets: 3, reps: 8 }, { sets: 3, reps: 8 }];
      section.exercises[0] = { name: "Dumbbell row", progression: "rows", group: "A" };
    }, "no se hace en la semana 2", "not done in week 2");
  });

  it("allows a table that skips a week the block is not done in", () => {
    const doc = base();
    const section = accessories(doc);
    doc.progressions.rows = [{ sets: 3, reps: 8 }, null, { sets: 3, reps: 8 }, { sets: 3, reps: 8 }];
    section.weeks = [1, 3, 4];
    section.exercises[0] = { name: "Dumbbell row", progression: "rows", group: "A" };
    expect(parseRoutineText(JSON.stringify(doc), "en").ok).toBe(true);
  });

  it("puts a group in the plan only for the weeks in which the block is done", () => {
    const doc = base();
    accessories(doc).weeks = [2, 4];
    const plan = expandParsedImport(okDoc(parseRoutineText(JSON.stringify(doc), "en"))).plan;
    expect(plan.weeks.map((week) => week.workouts[0]!.sections.some((section) => section.label === "Accessories"))).toEqual([false, true, false, true]);
  });
});

describe("hostile input", () => {
  it("refuses control, invisible and direction characters in a group line, and in a label", () => {
    for (const bad of ["‮", "​", "\u0000", " "]) {
      expect(errorsOf(md(`* group: A${bad} | rounds: 3\n* Row | 3 x 8 | group: A\n* Push-up | 3 x 8 | group: A`), "en").length, JSON.stringify(bad)).toBeGreaterThan(0);
      expect(errorsOf(md(`* group: A | rounds: 3\n* Row | 3 x 8 | group: A${bad}\n* Push-up | 3 x 8 | group: A`), "en").length, JSON.stringify(bad)).toBeGreaterThan(0);
    }
    const json = JSON.stringify({ ...JSON.parse(ROUTINE_FORMAT_EXAMPLE), name: "x‮y" });
    expect(errorsOf(json, "en").length).toBeGreaterThan(0);
  });

  it("refuses html, scripts and links as a label, and only ever shows them as text (the screen escapes it)", () => {
    for (const label of ["<script>", "javascript:alert(1)", "[x](http://a.b)", "../../etc", "__proto__", "constructor", "A\\|B"]) {
      const errors = errorsOf(md(`* group: ${label} | rounds: 3\n* Row | 3 x 8 | group: A\n* Push-up | 3 x 8 | group: A`), "en");
      expect(errors.length, label).toBeGreaterThan(0);
    }
  });

  it("does not let a group key reach the prototype of anything", () => {
    const polluted = JSON.stringify(JSON.parse(ROUTINE_FORMAT_EXAMPLE)).replace('"groups":[{', '"groups":[{"__proto__":{"x":1},');
    expect(parseRoutineText(polluted, "en").ok).toBe(false);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect(errorsOf(md(`* group: A | rounds: 3 | __proto__: 1\n* Row | 3 x 8 | group: A\n* Push-up | 3 x 8 | group: A`), "en").length).toBeGreaterThan(0);
    expect(({} as Record<string, unknown>)["1"]).toBeUndefined();
  });

  it("stays fast with very many group lines and very long values, and stops at the limits", () => {
    const started = performance.now();
    const many = md(Array.from({ length: 400 }, (_, i) => `* group: ${String.fromCharCode(65 + (i % 26))} | rounds: 3`).join("\n"));
    const outcome = parseRoutineText(many, "en");
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.length).toBeLessThanOrEqual(30);
    const long = md(`* group: ${"A".repeat(3900)} | rounds: 3`);
    expect(errorsOf(long, "en").length).toBeGreaterThan(0);
    const digits = md(`* group: A | rounds: ${"9".repeat(3000)}\n* Row | 3 x 8 | group: A\n* Push-up | 3 x 8 | group: A`);
    expect(errorsOf(digits, "en").length).toBeGreaterThan(0);
    const pipes = md(`* group: A${" |".repeat(1500)}`);
    expect(errorsOf(pipes, "en").length).toBeGreaterThan(0);
    expect(performance.now() - started).toBeLessThan(1500);
  });

  it("refuses a deep or huge JSON with groups before it works on them", () => {
    const doc = JSON.parse(ROUTINE_FORMAT_EXAMPLE) as { sessions: { sections: { groups: unknown[] }[] }[] };
    doc.sessions[0]!.sections[2]!.groups = Array.from({ length: 5000 }, () => ({ label: "A", rounds: 2 }));
    const outcome = parseRoutineText(JSON.stringify(doc), "en");
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.length).toBeLessThanOrEqual(30);
  });
});

describe("a bad label gives one error, shown safely, and a name that looks like a group is a name", () => {
  const withLabel = (label: string) => {
    const doc = JSON.parse(ROUTINE_FORMAT_EXAMPLE) as { sessions: { sections: { label: string; groups?: { label: string }[]; exercises: Record<string, unknown>[] }[] }[] };
    const section = doc.sessions[0]!.sections.find((item) => item.label === "Accessories")!;
    section.groups![0]!.label = label;
    for (const line of section.exercises) line.group = label;
    return JSON.stringify(doc);
  };

  it("answers once for a hostile label in JSON, without echoing the direction override or the huge text", () => {
    for (const label of ["‮A", "__proto__", "x".repeat(5000), "AB", "a"]) {
      for (const locale of ["es", "en"] as const) {
        const errors = errorsOf(withLabel(label), locale);
        expect(errors.length, JSON.stringify(label.slice(0, 10))).toBeGreaterThanOrEqual(1);
        expect(errors.filter((issue) => /group|grupo|letra|letter|label/i.test(issue.message)).length, label.slice(0, 10)).toBeLessThanOrEqual(2 * 2);
        for (const issue of errors) {
          expect(issue.message).not.toMatch(/[‪-‮⁦-⁩]/);
          expect(issue.message.length).toBeLessThan(400);
        }
      }
    }
    expect(errorsOf(withLabel("AB"), "en").map((issue) => issue.message).filter((message) => message.includes("not declared") || message.includes("at least two"))).toEqual([]);
  });

  it("echoes a label that is a valid letter but undeclared through the safe path", () => {
    const text = withLabel("A").replace('"groups":[{"label":"A"', '"groups":[{"label":"B"');
    expect(text).toContain('"label":"B"');
    const messages = errorsOf(text, "en").map((issue) => issue.message);
    expect(messages.some((message) => message.includes("The group A is not declared"))).toBe(true);
  });

  it("reads `* Grupo: Core | 3 x 10` as an exercise called Grupo: Core, not as a group", () => {
    const outcome = parseRoutineText(md("* Grupo: Core | 3 x 10\n* Group: Pull | 2 x 8"), "en");
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.doc.sessions[0]!.sections[0]!.exercises.map((line) => line.name)).toEqual(["Grupo: Core", "Group: Pull"]);
  });

  it("still reads a header with one letter, and a header with a bad label and group keys gets its own message", () => {
    expect(parseRoutineText(md(SUPERSET), "en").ok).toBe(true);
    expect(errorsOf(md("* group: AB | rounds: 3\n* Row | 3 x 8"), "en")[0]!.message).toContain("one capital letter");
  });
});

describe("rules between the lines of a plan, the copy of the database rules", () => {
  const g = (label: string, position: number, rounds = 3, restSeconds: number | null = 60): { group: PlannedGroup } => ({ group: { label, position, rounds, restSeconds } });
  const plain = {};

  it("accepts groups, a group of the largest size and lines around them", () => {
    expect(checkExerciseGroups([plain, g("A", 1), g("A", 2), plain, g("B", 1), g("B", 2), g("B", 3)])).toEqual([]);
    expect(checkExerciseGroups(Array.from({ length: GROUP_MAX_LINES }, (_, i) => g("C", i + 1)))).toEqual([]);
    expect(checkExerciseGroups([])).toEqual([]);
  });

  it("finds a group of one line, one of eleven, numbers out of order, mixed values and lines that are not consecutive", () => {
    expect(checkExerciseGroups([g("A", 1)]).map((p) => p.code)).toEqual(["group_too_small"]);
    expect(checkExerciseGroups(Array.from({ length: 11 }, (_, i) => g("A", Math.min(i + 1, 10))))[0]!.code).toBe("group_too_big");
    expect(checkExerciseGroups([g("A", 2), g("A", 1)]).map((p) => p.code)).toEqual(["group_positions"]);
    expect(checkExerciseGroups([g("A", 1, 3), g("A", 2, 4)]).map((p) => p.code)).toEqual(["group_mixed_values"]);
    expect(checkExerciseGroups([g("A", 1, 3, 60), g("A", 2, 3, null)]).map((p) => p.code)).toEqual(["group_mixed_values"]);
    expect(checkExerciseGroups([g("A", 1), plain, g("A", 2)])).toEqual([{ index: 1, code: "group_not_consecutive", label: "A" }]);
    expect(checkExerciseGroups([g("A", 1), g("B", 1), g("A", 2), g("B", 2)]).map((p) => p.code)).toContain("group_not_consecutive");
  });

  it("is applied to a plan before it is sent: a broken group stops at the first check, with the place", () => {
    const line = { slug: "row", position: 1, sets: 3, repsMin: 8, repsMax: 8, loadType: "bodyweight" as const, percent1rm: null, fixedKg: null, targetRpe: null, restSeconds: null };
    const plan = (lines: object[]) => ({
      phases: [],
      weeks: [{ weekNumber: 1, phaseIndex: 0, notes: null, workouts: [{ weekday: 1, title: "Day", kind: "gym", sections: [{ position: 1, label: "Main", kind: "strength", durationMinutes: null, exercises: lines }] }] }],
    });
    expect(programPlanSchema.safeParse(plan([{ ...line, ...g("A", 1) }, { ...line, position: 2, ...g("A", 2) }])).success).toBe(true);
    const single = programPlanSchema.safeParse(plan([{ ...line, ...g("A", 1) }]));
    expect(single.success).toBe(false);
    if (!single.success) expect(single.error.issues[0]!.path.join(".")).toContain("exercises.0.group");
    expect(programPlanSchema.safeParse(plan([{ ...line, sets: 5, ...g("A", 1) }, { ...line, position: 2, ...g("A", 2) }])).success).toBe(false);
    expect(programPlanSchema.safeParse(plan([{ ...line, restSeconds: 90, ...g("A", 1) }, { ...line, position: 2, ...g("A", 2) }])).success).toBe(false);
    expect(programPlanSchema.safeParse(plan([{ ...line, ...g("a", 1) }, { ...line, position: 2, ...g("a", 2) }])).success).toBe(false);
    expect(programPlanSchema.safeParse(plan([{ ...line, ...g("A", 11) }, { ...line, position: 2, ...g("A", 12) }])).success).toBe(false);
    expect(() => programPlanPayload(plan([{ ...line, ...g("A", 1) }]) as never, new Map([["row", "id"]]))).toThrow(/invalid plan/);
  });
});
