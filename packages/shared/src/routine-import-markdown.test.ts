import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { expandParsedImport, hasUnsafeCharacters, PROGRAM_IMPORT_MAX_BYTES, programImportSchema, utf8Length } from "./program-import";
import { ROUTINE_FORMAT_EXAMPLE, ROUTINE_FORMAT_EXAMPLE_MARKDOWN } from "./program-import-example";
import { MAX_MARKDOWN_LINE, readRoutineMarkdown } from "./program-import-markdown";
import { markdownIssueMessages, markdownMessages } from "./program-import-markdown-messages";
import { importMessages, parseRoutineText, type ParseOutcome } from "./program-import-parse";

// The markdown reader of issue 140, part B (ADR 0018). Both files are made up. The markdown must read to exactly the model that
// the JSON of part A holds, and every way to write it wrong must say which line and why, in Spanish and in English.

const docs = join(import.meta.dirname, "..", "..", "..", "docs", "examples");
const fixtureJson = readFileSync(join(docs, "routine-import.example.json"), "utf8");
const fixtureMd = readFileSync(join(docs, "routine-import.example.md"), "utf8");
const small = ROUTINE_FORMAT_EXAMPLE_MARKDOWN;

function modelOf(outcome: ParseOutcome) {
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.errors));
  return outcome.doc;
}

/** The 1 based line of the first line that contains the text */
function lineOf(text: string, needle: string): number {
  const index = text.split(/\r\n|\r|\n/).findIndex((row) => row.includes(needle));
  if (index < 0) throw new Error(`no line has ${needle}`);
  return index + 1;
}

/** The text with one piece replaced, and a check that the piece was there */
function change(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`no ${from}`);
  return text.replace(from, to);
}

function errorsOf(text: string, locale: "en" | "es" = "en") {
  const outcome = parseRoutineText(text, locale);
  if (outcome.ok) throw new Error("expected problems");
  return outcome.errors;
}

describe("equivalence with the JSON of part A", () => {
  it("reads the long fictional block to exactly the same model as the JSON", () => {
    expect(modelOf(parseRoutineText(fixtureMd, "en"))).toEqual(modelOf(parseRoutineText(fixtureJson, "en")));
  });

  it("expands to the same plan, week by week", () => {
    const fromMd = expandParsedImport(modelOf(parseRoutineText(fixtureMd, "es")));
    const fromJson = expandParsedImport(modelOf(parseRoutineText(fixtureJson, "es")));
    expect(fromMd).toEqual(fromJson);
    expect(fromMd.plan.weeks).toHaveLength(13);
  });

  it("reads the small example of the prompt to the same model as its JSON twin", () => {
    expect(modelOf(parseRoutineText(small, "en"))).toEqual(modelOf(parseRoutineText(ROUTINE_FORMAT_EXAMPLE, "en")));
  });

  it("gives the same model in Spanish and in English", () => {
    expect(modelOf(parseRoutineText(fixtureMd, "es"))).toEqual(modelOf(parseRoutineText(fixtureMd, "en")));
  });

  it("tells JSON from markdown by the first character, even after spaces or a byte order mark", () => {
    expect(parseRoutineText(`\n  ${fixtureJson}`, "en").ok).toBe(true);
    expect(parseRoutineText(String.fromCharCode(0xfeff) + fixtureMd, "en").ok).toBe(true);
    // A broken JSON is still told as JSON
    const broken = errorsOf(fixtureJson.replace('"weeks": 13,', '"weeks": 13 "x"'));
    expect(broken[0]!.message).toContain("JSON");
  });

  it("does not turn a file that fails the JSON path into a markdown one", () => {
    const errors = errorsOf("[1, 2, 3]");
    expect(errors[0]!.message).toContain("JSON");
  });

  it("keeps the fictional markdown free of anything personal", () => {
    expect(fixtureMd).toMatch(/Made up example/);
    expect(fixtureMd).not.toMatch(/https?:|[\w.]+@[\w.]+\.\w+/);
  });
});

describe("the format, written in different ways", () => {
  const withBody = (body: string, head = "weeks: 2") => `# Test\n\n${head}\n\n## Monday: Day\n\n### Block\n\nkind: strength\n\n${body}\n`;
  const first = (body: string, head?: string) => {
    const doc = modelOf(parseRoutineText(withBody(body, head), "en"));
    return doc.sessions[0]!.sections[0]!.exercises[0]!;
  };

  it("reads sets x reps, a range, a unit and each way to say the load", () => {
    expect(first("* Row | 4 x 8").fixed).toEqual({ sets: 4, reps: 8 });
    expect(first("* Row | 4 × 8-10").fixed).toEqual({ sets: 4, reps: [8, 10] });
    expect(first("* Plank | 3 x 45 s").measure).toBe("seconds");
    expect(first("* Carry | 3 x 30 m @ 40 kg")).toMatchObject({ measure: "meters", loadType: "fixed_kg", fixed: { fixedKg: 40 } });
    expect(first("* Squat | 3 x 5 @ 72,5 %")).toMatchObject({ loadType: "percent_1rm", fixed: { percent1rm: 72.5 } });
    expect(first("* Press | 3 x 8 @ RPE 7.5")).toMatchObject({ loadType: "rpe", fixed: { rpe: 7.5 } });
    expect(first("* Dip | 3 x 8 + 10 kg")).toMatchObject({ loadType: "bodyweight", fixed: { fixedKg: 10 } });
    expect(first("* Dip | 3 x 8 @ bodyweight").loadType).toBe("bodyweight");
  });

  it("reads a long run or a long ride, five digits included", () => {
    expect(first("* Run | 1 x 5000 m")).toMatchObject({ measure: "meters", fixed: { sets: 1, reps: 5000 } });
    expect(first("* Ride | 1 x 20000-30000 m")).toMatchObject({ measure: "meters", fixed: { reps: [20000, 30000] } });
    expect(first("* Ride | 1 x 28800 s")).toMatchObject({ measure: "seconds", fixed: { reps: 28800 } });
  });

  it("reads a five digit amount in a progression table", () => {
    const table = "## Progressions\n\n### t\n\n| week | sets | reps |\n| --- | --- | --- |\n| 1 | 1 | 10000-30000 |\n| 2 | 1 | 20000 |\n";
    const doc = modelOf(parseRoutineText(`${withBody("* Ride | table t | measure: meters")}\n${table}`, "en"));
    expect(doc.progressions.t).toMatchObject([{ reps: [10000, 30000] }, { reps: 20000 }]);
  });

  it("reads free text, with or without sets, rest and the other keys", () => {
    expect(first("* Bike | text: 10 min").fixed).toEqual({ text: "10 min" });
    expect(first("* Single | 1 x 1 @ 90% | text: heavy single at the end | rest: 3 min").fixed).toEqual({ sets: 1, reps: 1, percent1rm: 90, text: "heavy single at the end", restSeconds: 180 });
    expect(first("* Row | 3 x 8 | rest: 90").fixed).toMatchObject({ restSeconds: 90 });
    expect(first("* Row | 3 x 8 | rest: 90 s").fixed).toMatchObject({ restSeconds: 90 });
    expect(first("* Row | 3 x 8 @ 40 kg | per side | unit: per arm | equipment: Cable | bar: 20 kg | rule: total | load: kg | cue: Slow down")).toMatchObject({
      perSide: true,
      unit: "per arm",
      equipment: "Cable",
      barKg: 20,
      loadRule: "total",
      loadType: "fixed_kg",
      cue: "Slow down",
    });
    expect(first("* Hold | 2 x 30 | measure: seconds").measure).toBe("seconds");
    expect(first("* Lunge | 3 x 8 | rule: per dumbbell").loadRule).toBe("per_dumbbell");
  });

  it("takes a slug between backticks and a name as it is written", () => {
    expect(first("* `back-squat` | 3 x 5")).toMatchObject({ exercise: "back-squat" });
    expect(first("* Back squat (low bar) | 3 x 5")).toMatchObject({ name: "Back squat (low bar)" });
  });

  it("lets a cue hold a colon, a dash and an escaped pipe", () => {
    expect(first("* Row | 3 x 8 | cue: Elbows in: 45 degrees - not wider \\| never flared").cue).toBe("Elbows in: 45 degrees - not wider | never flared");
  });

  it("accepts the bullets *, - and +, tabs, CRLF and a final line without a break", () => {
    const text = withBody("- Row | 3 x 8\n+ Curl | 3 x 12").replace(/\n/g, "\r\n").trimEnd();
    const doc = modelOf(parseRoutineText(text, "en"));
    expect(doc.sessions[0]!.sections[0]!.exercises).toHaveLength(2);
    expect(modelOf(parseRoutineText(withBody("*\tRow\t| 3 x 8"), "en")).sessions).toHaveLength(1);
  });

  it("reads the titles, keys and columns in Spanish too", () => {
    const text = [
      "# Bloque de prueba",
      "",
      "objetivo: Ejemplo",
      "semanas: 2",
      "",
      "## Fases",
      "",
      "| fase | tipo | semanas |",
      "| --- | --- | --- |",
      "| Fuerza | strength | 1-2 |",
      "",
      "## Semanas",
      "",
      "| semana | etiqueta | km | nivel core | notas |",
      "| --- | --- | --- | --- | --- |",
      "| 2 | 9-15 ene | 12 | 2 | Más suave |",
      "",
      "## Miércoles: Pierna",
      "",
      "tipo: gym",
      "semanas: 1-2",
      "",
      "### Fuerza",
      "",
      "tipo: strength",
      "minutos: 40",
      "",
      "* Sentadilla | tabla sq | equipo: Barra | barra: 20 | indicacion: Rodillas fuera | por lado",
      "",
      "## Progresiones",
      "",
      "### sq",
      "",
      "| semana | series | repeticiones | % | descanso |",
      "| --- | --- | --- | --- | --- |",
      "| 1 | 5 | 5 | 70 | 180 |",
      "| 2 | 5 | 5 | 72.5 | 180 |",
    ].join("\n");
    const doc = modelOf(parseRoutineText(text, "es"));
    expect(doc).toMatchObject({
      name: "Bloque de prueba",
      goal: "Ejemplo",
      weeks: 2,
      weekLabels: [null, "9-15 ene"],
      weekRunKm: [null, 12],
      coreLevels: [null, 2],
      weekNotes: [null, "Más suave"],
    });
    expect(doc.sessions[0]).toMatchObject({ weekday: 3, weeks: [1, 2] });
    expect(doc.sessions[0]!.sections[0]).toMatchObject({ durationMinutes: 40 });
    expect(doc.sessions[0]!.sections[0]!.exercises[0]).toMatchObject({ name: "Sentadilla", progression: "sq", loadType: "percent_1rm", perSide: true, barKg: 20, cue: "Rodillas fuera" });
  });

  it("keeps a week without a row in a table as a week where it is not done", () => {
    const text = `${withBody("* Row | table t")}\n## Progressions\n\n### t\n\n| week | sets | reps |\n| --- | --- | --- |\n| 2 | 3 | 8 |\n`;
    const doc = modelOf(parseRoutineText(text, "en"));
    expect(doc.progressions.t).toEqual([null, { sets: 3, reps: 8 }]);
    expect(expandParsedImport(doc).plan.weeks[0]!.workouts[0]!.sections).toHaveLength(0);
  });

  it("reads the weeks of a day as lists and ranges", () => {
    const text = withBody("* Row | 3 x 8", "weeks: 12").replace("## Monday: Day", "## Monday: Day\n\nweeks: 1-3, 5, 7 - 9");
    expect(modelOf(parseRoutineText(text, "en")).sessions[0]!.weeks).toEqual([1, 2, 3, 5, 7, 8, 9]);
  });
});

describe("every kind of problem, with the line of the markdown", () => {
  type Case = { name: string; text: string; line: number | string; es: string; en: string };
  const resolve = (entry: Case): number => {
    const find = entry.line;
    if (typeof find === "number") return find;
    const rows = entry.text.split(/\r\n|\r|\n/);
    if (find.startsWith("=")) return rows.findIndex((row) => row.trim() === find.slice(1)) + 1;
    if (find.startsWith("last:")) return rows.map((row, i) => (row.includes(find.slice(5)) ? i + 1 : 0)).reduce((a, b) => Math.max(a, b), 0);
    // The line may be one the mutation removed or changed, then it is looked for in the original
    try {
      return lineOf(entry.text, find);
    } catch {
      return lineOf(small, find);
    }
  };
  const mutate = (from: string, to: string) => change(small, from, to);
  const at = (needle: string) => needle;

  const cases: Case[] = [
    { name: "a prose paragraph before the title", text: `Here is my routine for the month\n\n${small}`, line: 1, es: "título de primer nivel", en: "first level heading" },
    { name: "a second title", text: `${small}\n# Another\n`, line: small.split("\n").length + 1, es: "Solo puede haber un título", en: "only one first level heading" },
    { name: "an unknown section", text: mutate("## Phases", "## Notes"), line: at("## Phases"), es: "Sección desconocida: Notes", en: "Unknown section: Notes" },
    { name: "a section twice", text: mutate("## Weeks", "## Phases"), line: at("## Weeks"), es: "ya apareció", en: "appeared before" },
    { name: "a heading level that is not used", text: mutate("### Strength", "#### Strength"), line: at("### Strength"), es: "Este nivel de título", en: "heading level is not used" },
    { name: "a day without a title", text: mutate("## Monday: Legs", "## Monday"), line: at("## Monday"), es: "necesita un título", en: "needs a title" },
    { name: "a block without a name", text: mutate("### Strength", "###"), line: at("=###"), es: "necesita un nombre", en: "needs a name" },
    { name: "a block without kind", text: mutate("### Strength\n\nkind: strength\n", "### Strength\n"), line: at("### Strength"), es: "Falta la clave kind", en: "key kind is missing" },
    { name: "a prose line inside a day", text: mutate("kind: warmup", "Start slowly and build up"), line: at("kind: warmup"), es: "No se entiende esta línea", en: "not understood" },
    { name: "an unknown key", text: mutate("kind: warmup", "kind: warmup\nintensity: high"), line: at("intensity"), es: "Clave desconocida: intensity", en: "Unknown key: intensity" },
    { name: "a key twice", text: mutate("kind: warmup", "kind: warmup\nkind: core"), line: at("kind: core"), es: "está repetida", en: "is repeated" },
    { name: "a key without a value", text: mutate("kind: warmup", "kind:"), line: at("kind:"), es: "no tiene valor", en: "has no value" },
    { name: "a key after the exercises", text: mutate("* Easy bike | text: 10 min | cue: Nose breathing only", "* Easy bike | text: 10 min\nminutes: 10"), line: at("minutes: 10"), es: "Las claves van", en: "Keys go right after" },
    { name: "weeks missing", text: mutate("weeks: 4\n", ""), line: at("## Phases"), es: "Falta la clave weeks", en: "key weeks is missing" },
    { name: "weeks that is not a number", text: mutate("weeks: 4", "weeks: four"), line: at("weeks: four"), es: "weeks debe ser", en: "weeks must be" },
    { name: "weeks above the limit", text: mutate("weeks: 4", "weeks: 99999999999"), line: at("weeks: 99999999999"), es: "weeks debe ser", en: "weeks must be" },
    { name: "a version that is not 1", text: mutate("weeks: 4", "version: 2\nweeks: 4"), line: at("version: 2"), es: "version debe ser 1", en: "version must be 1" },
    { name: "a list of weeks that is broken", text: mutate("kind: run", "kind: run\nweeks: 1-x"), line: at("weeks: 1-x"), es: "lista de semanas", en: "list of weeks" },
    { name: "a bullet outside a block", text: mutate("### Run\n\nkind: sprint\n\n* Easy run | table run", "* Easy run | table run"), line: at("* Easy run"), es: "va dentro de un bloque", en: "goes inside a block" },
    { name: "a nested list", text: mutate("* Pull-up | 3 x 5-8 + 5 kg", "* Pull-up | 3 x 5-8 + 5 kg\n  * with a belt"), line: at("with a belt"), es: "No se aceptan listas anidadas", en: "Nested lists" },
    { name: "a table outside a section", text: mutate("kind: run", "kind: run\n\n| a | b |\n| - | - |"), line: at("| a | b |"), es: "Una tabla solo va", en: "A table only goes" },
    { name: "a second table in a section", text: mutate("| 4 | 23-29 Jan | 8 | 1 | Deload week: lighter loads, same movement |", "| 4 | 23-29 Jan | 8 | 1 | Deload week: lighter loads, same movement |\n\n| week |\n| --- |"), line: at("=| week |"), es: "ya tiene una tabla", en: "already has a table" },
    { name: "a table without its separator", text: mutate("| --- | --- | --- |\n| Strength", "| Strength"), line: at("| Strength"), es: "fila separadora", en: "separator row" },
    { name: "an unknown column", text: mutate("| phase | kind | weeks |", "| phase | kind | weeks | color |"), line: at("| phase | kind"), es: "Columna desconocida: color", en: "Unknown column: color" },
    { name: "a column twice", text: mutate("| phase | kind | weeks |", "| phase | kind | kind | weeks |"), line: at("| phase | kind"), es: "está repetida", en: "is repeated" },
    { name: "a missing column", text: mutate("| week | sets | reps | % | rest |", "| sets | reps | % | rest |").replace(/\n\| (\d) \| (\d)/g, "\n| $2"), line: at("| sets | reps"), es: "Falta la columna week", en: "column week is missing" },
    { name: "a row with the wrong number of cells", text: mutate("| 1 | 5 | 5 | 70 | 180 |", "| 1 | 5 | 5 | 70 |"), line: at("| 1 | 5 | 5 | 70 |"), es: "4 celdas y la tabla tiene 5", en: "4 cells and the table has 5" },
    { name: "a cell that is not a number", text: mutate("| 2 | 5 | 5 | 72.5 | 180 |", "| 2 | 5 | 5 | heavy | 180 |"), line: at("| heavy |"), es: "Columna %", en: "Column %" },
    { name: "reps that are not reps", text: mutate("| 2 | 5 | 5 | 72.5 | 180 |", "| 2 | 5 | many | 72.5 | 180 |"), line: at("| many |"), es: "un número o un rango", en: "a number or a range" },
    { name: "a rest that is not a time", text: mutate("| 2 | 5 | 5 | 72.5 | 180 |", "| 2 | 5 | 5 | 72.5 | soon |"), line: at("| soon |"), es: "segundos o minutos", en: "seconds or minutes" },
    { name: "a week that does not exist", text: mutate("| 1 | 5 km easy |", "| 9 | 5 km easy |"), line: at("| 9 | 5 km easy |"), es: "La semana 9 no existe", en: "Week 9 does not exist" },
    { name: "a week row twice", text: mutate("| 2 | 6 km easy |", "| 1 | 6 km easy |"), line: at("| 1 | 6 km easy |"), es: "ya tiene fila", en: "already has a row" },
    { name: "weeks of a phase that are not a range", text: mutate("| Strength | strength | 1-3 |", "| Strength | strength | first |"), line: at("| Strength |"), es: "Semanas de la fase", en: "Weeks of the phase" },
    { name: "a phase kind that is not one", text: mutate("| Strength | strength | 1-3 |", "| Strength | heavy | 1-3 |"), line: at("| Strength |"), es: "Debe ser uno de", en: "Must be one of" },
    { name: "phases that leave a gap", text: mutate("| Deload | deload | 4 |", "| Deload | deload | 3-4 |"), line: at("| Deload |"), es: "Debe empezar en la semana 4", en: "Must start at week 4" },
    { name: "a table name twice", text: mutate("### run", "### squat"), line: at("last:### squat"), es: "Ya hay una tabla llamada squat", en: "already a table called squat" },
    { name: "a table without a name", text: mutate("### run", "###"), line: at("=###"), es: "necesita un nombre", en: "needs a name" },
    { name: "a reserved table name", text: mutate("### run", "### __proto__"), line: at("### __proto__"), es: "Nombre de tabla reservado", en: "Reserved table name" },
    { name: "an exercise without a name", text: mutate("* Pull-up |", "* | 3 x 5 |").replace("* | 3 x 5 | 3 x 5-8 + 5 kg", "* | 3 x 5"), line: at("* | 3 x 5"), es: "necesita un nombre", en: "needs a name" },
    { name: "an exercise without a prescription", text: mutate("* Pull-up | 3 x 5-8 + 5 kg", "* Pull-up | cue: slow"), line: at("* Pull-up"), es: "no tiene prescripción", en: "has no prescription" },
    { name: "a part that is not understood", text: mutate("* Pull-up | 3 x 5-8 + 5 kg", "* Pull-up | do it slowly"), line: at("* Pull-up"), es: "No se entiende esta parte", en: "not understood: do it slowly" },
    { name: "a prescription that is broken", text: mutate("3 x 5-8 + 5 kg", "3 sets of 5"), line: at("* Pull-up"), es: "No se entiende esta parte", en: "not understood: 3 sets of 5" },
    { name: "two prescriptions", text: mutate("3 x 5-8 + 5 kg", "3 x 5 | 4 x 6"), line: at("* Pull-up"), es: "ya tiene una prescripción", en: "already has a prescription" },
    { name: "a load that is not understood", text: mutate("3 x 5-8 + 5 kg", "3 x 5 @ heavy"), line: at("* Pull-up"), es: "No se entiende la carga heavy", en: "load heavy is not understood" },
    { name: "a unit that is not understood", text: mutate("3 x 5-8 + 5 kg", "3 x 5 minutes"), line: at("* Pull-up"), es: "Unidad no reconocida: minutes", en: "Unit not recognized: minutes" },
    { name: "an unknown key in a line", text: mutate("per side | unit: per leg", "per side | tempo: slow"), line: at("tempo: slow"), es: "Clave desconocida: tempo", en: "Unknown key: tempo" },
    { name: "a key twice in a line", text: mutate("unit: per leg", "unit: per leg | unit: again"), line: at("unit: again"), es: "está repetida", en: "is repeated" },
    { name: "a line key without a value", text: mutate("unit: per leg", "unit:"), line: at("unit:"), es: "no tiene valor", en: "has no value" },
    { name: "a bar that is not a number", text: mutate("bar: 20", "bar: heavy"), line: at("bar: heavy"), es: "bar: se esperaba un número", en: "bar: expected a number" },
    { name: "a bar on a bodyweight line", text: mutate("3 x 5-8 + 5 kg", "3 x 5-8 | bar: 20"), line: at("* Pull-up"), es: "bar solo va con", en: "bar only goes with" },
    { name: "a load said twice in different ways", text: mutate("3 x 6-8 @ RPE 8", "3 x 6-8 @ RPE 8 | load: percent"), line: at("* Split squat"), es: "La carga se dice dos veces", en: "load is given twice" },
    { name: "a load that is not one", text: mutate("3 x 6-8 @ RPE 8", "3 x 6-8 | load: heavy"), line: at("* Split squat"), es: "load debe ser", en: "load must be" },
    { name: "a measure that clashes with the unit", text: mutate("3 x 6-8 @ RPE 8", "3 x 6-8 s | measure: meters"), line: at("* Split squat"), es: "measure:", en: "measure:" },
    { name: "a rule that is not one", text: mutate("per side | unit: per leg", "per side | rule: heavy"), line: at("* Split squat"), es: "Debe ser uno de", en: "Must be one of" },
    { name: "text on a line with a table", text: mutate("table squat |", "table squat | text: hi |"), line: at("table squat"), es: "text: no va con una tabla", en: "text: does not go with a table" },
    { name: "rest on a line with a table", text: mutate("table squat |", "table squat | rest: 90 |"), line: at("table squat"), es: "rest: no va con una tabla", en: "rest: does not go with a table" },
    { name: "a table that does not exist", text: mutate("table run", "table walk"), line: at("table walk"), es: "No existe la tabla de progresión", en: "no progression table" },
    { name: "a table with two kinds of load and no say", text: mutate("| week | sets | reps | % | rest |\n| --- | --- | --- | --- | --- |\n| 1 | 5 | 5 | 70 | 180 |", "| week | sets | reps | % | kg |\n| --- | --- | --- | --- | --- |\n| 1 | 5 | 5 | 70 | 80 |"), line: at("table squat"), es: "más de una columna de carga", en: "more than one load column" },
    { name: "a load missing in a row of a table", text: mutate("| 2 | 5 | 5 | 72.5 | 180 |", "| 2 | 5 | 5 | | 180 |"), line: at("| 2 | 5 | 5 | | 180 |"), es: "Falta el porcentaje", en: "percent is missing" },
    { name: "sets without reps in a row", text: mutate("| 2 | 5 | 5 | 72.5 | 180 |", "| 2 | 5 | | 72.5 | 180 |"), line: at("| 2 | 5 | | 72.5"), es: "Pon sets y reps juntos", en: "Give sets and reps together" },
    { name: "reps above what the measure allows", text: mutate("3 x 6-8 @ RPE 8", "3 x 600 @ RPE 8"), line: at("* Split squat"), es: "Por encima de 200", en: "Above 200" },
    { name: "a slug that is not a slug", text: mutate("* Back squat |", "* `Back Squat!` |"), line: at("* `Back Squat!`"), es: "Formato no válido", en: "Not a valid format" },
    { name: "a name that is too long", text: mutate("* Back squat |", `* ${"x".repeat(130)} |`), line: at("xxxxxxxx"), es: "Máximo 120", en: "At most 120" },
    { name: "two days on the same weekday", text: mutate("## Wednesday: Run", "## Monday: Run"), line: at("## Monday: Run"), es: "mismo día", en: "same weekday" },
    { name: "a code fence around the file", text: `\`\`\`markdown\n${small}\`\`\`\n`, line: 1, es: "vallas de código", en: "code fences" },
    { name: "a file with no day at all", text: "# Only a title\n\nweeks: 2\n", line: 1, es: "Falta al menos un día", en: "At least one day is missing" },
  ];

  for (const entry of cases) {
    it(`${entry.name}`, () => {
      const line = resolve(entry);
      const es = errorsOf(entry.text, "es");
      const en = errorsOf(entry.text, "en");
      expect(es.some((issue) => issue.line === line && issue.message.includes(entry.es)), `es ${JSON.stringify(es)}`).toBe(true);
      expect(en.some((issue) => issue.line === line && issue.message.includes(entry.en)), `en ${JSON.stringify(en)}`).toBe(true);
    });
  }

  describe("units and decimals are not mixed up", () => {
    const row = (cells: string) => change(small, "| 2 | 5 | 5 | 72.5 | 180 |", cells);
    const kgTable = (cell: string) => change(change(small, "| week | sets | reps | % | rest |", "| week | sets | reps | kg | rest |"), "| 2 | 5 | 5 | 72.5 | 180 |", `| 2 | 5 | 5 | ${cell} | 180 |`).replace("table squat", "table squat | load: kg");

    it("refuses a kg value in the % column and a % value in the kg column, with the line", () => {
      for (const cell of ["70kg", "70 kg", "70 %kg"]) {
        const text = row(`| 2 | 5 | 5 | ${cell} | 180 |`);
        expect(errorsOf(text).some((issue) => issue.line === lineOf(text, cell) && issue.message.includes("Column %")), cell).toBe(true);
        expect(errorsOf(text, "es").some((issue) => issue.line === lineOf(text, cell) && issue.message.includes("Columna %")), cell).toBe(true);
      }
      for (const cell of ["80%", "80 %"]) {
        const text = kgTable(cell);
        expect(errorsOf(text).some((issue) => issue.line === lineOf(text, cell) && issue.message.includes("Column kg")), cell).toBe(true);
      }
    });

    it("still takes the matching suffix or none", () => {
      const percent = modelOf(parseRoutineText(row("| 2 | 5 | 5 | 72.5 % | 180 |"), "en"));
      expect(percent.progressions.squat![1]).toMatchObject({ percent1rm: 72.5 });
      const kg = modelOf(parseRoutineText(kgTable("80 kg"), "en"));
      expect(kg.progressions.squat![1]).toMatchObject({ fixedKg: 80 });
    });

    it("refuses a comma and exactly three digits, in cells and in the load forms", () => {
      const texts = [
        row("| 2 | 5 | 5 | 1,234 | 180 |"),
        kgTable("1,234 kg"),
        change(small, "3 x 6-8 @ RPE 8", "3 x 6-8 @ 1,234 kg"),
        change(small, "3 x 5-8 + 5 kg", "3 x 5-8 + 1,234 kg"),
        change(small, "bar: 20", "bar: 1,234"),
      ];
      for (const text of texts) {
        const needle = text.includes("bar: 1,234") ? "bar: 1,234" : "1,234";
        const line = lineOf(text, needle);
        expect(errorsOf(text, "en").some((issue) => issue.line === line && issue.message.includes("thousands separator"))).toBe(true);
        expect(errorsOf(text, "es").some((issue) => issue.line === line && issue.message.includes("separador de miles"))).toBe(true);
      }
    });

    it("allows up to two decimals with a comma", () => {
      expect(modelOf(parseRoutineText(change(small, "3 x 6-8 @ RPE 8", "3 x 6-8 @ 72,5 kg"), "en")).sessions[0]!.sections[1]!.exercises[1]!.fixed).toMatchObject({ fixedKg: 72.5 });
      expect(errorsOf(change(small, "3 x 6-8 @ RPE 8", "3 x 6-8 @ 72,55555 kg")).length).toBeGreaterThan(0);
    });
  });

  it("does not read again a table line that was already rejected", () => {
    const text = change(small, "| 2 | 5 | 5 | 72.5 | 180 |", "| 2 | 5 | 5 | 72.5‮ | 180 |");
    const errors = errorsOf(text);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.line).toBe(lineOf(text, "| 2 | 5 | 5 | 72.5"));
  });

  it("gives a readable place, not the path of the JSON", () => {
    const errors = errorsOf(change(small, "3 x 6-8 @ RPE 8", "3 x 600 @ RPE 8"));
    expect(errors[0]!.path).toBe("Monday: Legs / Strength / Split squat");
    const table = errorsOf(change(small, "| 2 | 5 | 5 | 72.5 | 180 |", "| 2 | 5 | | 72.5 | 180 |"));
    expect(table[0]!.path).toBe("squat / #2");
  });

  it("does not use the names of the JSON fields in the markdown messages", () => {
    const words = ["percent1rm", "fixedKg", "loadType", "firstWeek", "barKg", "progression"];
    for (const locale of ["es", "en"] as const) {
      for (const text of [...Object.values(markdownMessages[locale]), ...Object.values(markdownIssueMessages[locale])]) {
        for (const word of words) expect(text, `${locale}: ${text}`).not.toContain(word);
      }
    }
  });
});

describe("a routine described only in prose", () => {
  const prose = [
    "My routine for the next three months",
    "",
    "On Mondays I do legs: squats five by five at seventy percent, then lunges.",
    "On Wednesdays I run an easy five kilometers.",
    "",
    "Every fourth week is a deload with lighter weights.",
  ].join("\n");

  it("gets clear errors with a line each and no guess", () => {
    for (const locale of ["es", "en"] as const) {
      const outcome = parseRoutineText(prose, locale);
      expect(outcome.ok).toBe(false);
      if (outcome.ok) continue;
      expect(outcome.errors.length).toBeGreaterThanOrEqual(3);
      for (const issue of outcome.errors) expect(issue.line).not.toBeNull();
      expect(outcome.errors[0]!.line).toBe(1);
      expect(outcome.errors[0]!.message).toContain(locale === "es" ? "título de primer nivel" : "first level heading");
    }
  });

  it("is not saved by adding a title: the lines are still not structure", () => {
    const outcome = parseRoutineText(`# My routine\n\n${prose}`, "en");
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.map((issue) => issue.line)).toEqual(expect.arrayContaining([3, 5, 6, 8]));
  });

  it("keeps the content of an unknown section out of the errors, one mistake is one error", () => {
    const text = change(small, "## Phases", "## Notes\n\nSome prose here\n\n| a | b |\n| - | - |\n\n### Sub\n\n* A | 3 x 4\n\n## Phases");
    const errors = errorsOf(text);
    expect(errors.filter((issue) => issue.line !== null && issue.line < lineOf(text, "## Phases") + 20)).toHaveLength(1);
  });
});

describe("hostile input", () => {
  const hostile = (needle: string, to: string) => change(small, needle, to);

  it("refuses control, invisible and bidirectional characters on the line where they are", () => {
    for (const bad of ["nul\u0000char", "bell\u0007", "flip\u202eevil", "isolate\u2066x", "c1\u0085control", "bom\ufeffinside", "zero\u200bwidth", "mark\u200eltr", "sep\u2028line", "lone\ud800surrogate"]) {
      const text = hostile("Nose breathing only", `Nose ${bad}`);
      const errors = errorsOf(text);
      expect(errors.some((issue) => issue.line === lineOf(text, "Easy bike") && issue.message.includes("characters")), bad).toBe(true);
    }
  });

  it("refuses them in a heading, a key, a table cell and a table name too", () => {
    for (const [from, to] of [["# Example block", "# Example\u202eblock"], ["goal: Short", "goal: Sh\u200bort"], ["| 2-8 Jan |", "| 2-8\u200f Jan |"], ["### squat", "### sq\u0000uat"]] as const) {
      const text = hostile(from, to);
      expect(errorsOf(text).some((issue) => issue.line === lineOf(text, to.slice(2, 6))), to).toBe(true);
    }
  });

  it("never shows the unsafe characters back in a message", () => {
    const text = hostile("| Strength | strength | 1-3 |", "| Strength | stren\u202egth | 1-3 |");
    const unknown = hostile("## Phases", "## Not\u202e a section");
    for (const source of [text, unknown]) {
      for (const issue of errorsOf(source)) expect(hasUnsafeCharacters(`${issue.message}${issue.path}`)).toBe(false);
    }
  });

  it("refuses a file above 200 KB counted in bytes, before reading it", () => {
    const text = `${small}\n${"ñ".repeat(PROGRAM_IMPORT_MAX_BYTES / 2)}`;
    expect(text.length).toBeLessThan(PROGRAM_IMPORT_MAX_BYTES);
    expect(utf8Length(text)).toBeGreaterThan(PROGRAM_IMPORT_MAX_BYTES);
    const errors = errorsOf(text);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain("200 KB");
  });

  it("refuses a very long line", () => {
    const text = hostile("Nose breathing only", "x".repeat(MAX_MARKDOWN_LINE + 1));
    expect(errorsOf(text).some((issue) => issue.line === lineOf(text, "Easy bike"))).toBe(true);
  });

  it("stays text only: html, links, images and scripts are kept as plain text and never followed", () => {
    const cue = '<script>alert(1)</script> [click](javascript:alert(1)) ![x](http://example.invalid/a.png) <img src=x onerror=alert(1)> `code` &amp; {{7*7}} ${process.exit()}';
    const text = hostile("Nose breathing only", cue);
    const doc = modelOf(parseRoutineText(text, "en"));
    expect(doc.sessions[0]!.sections[0]!.exercises[0]!.cue).toBe(cue);
  });

  it("reads html on its own line as an error, not as markup", () => {
    const text = hostile("## Phases", "<div onclick=alert(1)>hi</div>\n\n## Phases");
    expect(errorsOf(text).some((issue) => issue.line === lineOf(text, "<div"))).toBe(true);
  });

  it("does not let a table name touch the prototype", () => {
    for (const name of ["__proto__", "constructor", "prototype"]) {
      const errors = errorsOf(hostile("### run", `### ${name}`));
      expect(errors.some((issue) => issue.message.includes(name))).toBe(true);
    }
    const doc = modelOf(parseRoutineText(small, "en"));
    expect(Object.getPrototypeOf(doc.progressions)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("refuses nesting: headings deeper than three levels and indented lines", () => {
    expect(errorsOf(hostile("### Strength", "#".repeat(500) + " Strength")).length).toBeGreaterThan(0);
    expect(errorsOf(hostile("* Pull-up", "    * Pull-up")).length).toBeGreaterThan(0);
  });

  it("handles an expanding week list without making the list", () => {
    const text = hostile("kind: run", "kind: run\nweeks: 1-99999999999");
    expect(errorsOf(text).some((issue) => issue.line === lineOf(text, "weeks: 1-9999"))).toBe(true);
  });

  it("answers fast to inputs made to make a pattern slow", () => {
    const started = Date.now();
    const inputs = [
      `${small}\n* A | ${"3 x 3 ".repeat(600)}`,
      `${small}\n${"| ".repeat(2000)}`,
      `${small}\n${" ".repeat(3900)}x`,
      `${small}\n* A | ${"9".repeat(3900)}`,
      `${small}\n* A | 3 x 5 @ ${"1".repeat(3900)}%`,
      `${small}\n${"a ".repeat(2000)}: x`,
      `${small}\n${"#".repeat(3900)}`,
      `# T\n${"\n".repeat(190_000)}`,
    ];
    for (const input of inputs) parseRoutineText(input, "en");
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("stops collecting problems, and says how many more there are", () => {
    const text = `${small}\n${Array.from({ length: 1000 }, (_, i) => `junk line ${i}`).join("\n")}\n`;
    const outcome = parseRoutineText(text, "en");
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.errors).toHaveLength(30);
      expect(outcome.truncated).toBeGreaterThan(900);
    }
  });
});

describe("limits, the same as part A", () => {
  const head = (weeks: number) => `# Limits\n\nweeks: ${weeks}\n`;
  const day = (n: number, blocks: string) => `\n## ${["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][n - 1]}: Day ${n}\n${blocks}`;
  const block = (lines: number) => `\n### Block\n\nkind: strength\n\n${Array.from({ length: lines }, (_, i) => `* Move ${i} | 3 x 8`).join("\n")}\n`;

  it("accepts 30 lines in a block and 12 blocks in a day, up to the 3000 lines of a program", () => {
    const text = head(8) + day(1, Array.from({ length: 12 }, () => block(30)).join(""));
    expect(parseRoutineText(text, "en").ok).toBe(true);
  });

  it("refuses 31 lines in a block", () => {
    const text = head(2) + day(1, block(31));
    expect(errorsOf(text).some((issue) => issue.message.includes("30"))).toBe(true);
  });

  it("refuses 13 blocks in a day", () => {
    const text = head(2) + day(1, Array.from({ length: 13 }, () => block(1)).join(""));
    expect(errorsOf(text).some((issue) => issue.message.includes("12"))).toBe(true);
  });

  it("refuses more than 60 weeks", () => {
    expect(errorsOf(head(61) + day(1, block(1))).some((issue) => issue.message.includes("60"))).toBe(true);
  });

  it("refuses more than 60 rows in a table", () => {
    const rows = Array.from({ length: 61 }, (_, i) => `| ${(i % 60) + 1} | 3 | 8 |`).join("\n");
    const text = `${head(60) + day(1, "\n### Block\n\nkind: strength\n\n* Move | table t")}\n## Progressions\n\n### t\n\n| week | sets | reps |\n| --- | --- | --- |\n${rows}\n`;
    expect(errorsOf(text).some((issue) => issue.message.includes("60"))).toBe(true);
  });

  it("refuses a program that expands to more than 3000 lines", () => {
    const sevenDays = [1, 2, 3, 4, 5, 6, 7].map((n) => day(n, Array.from({ length: 12 }, () => block(30)).join(""))).join("");
    const text = head(60) + sevenDays;
    const errors = errorsOf(text);
    expect(errors.some((issue) => issue.message.includes("3000"))).toBe(true);
  });

  it("keeps a real size of block inside the limits: 13 weeks of the fictional fixture is far below 200 KB", () => {
    expect(utf8Length(fixtureMd)).toBeLessThan(PROGRAM_IMPORT_MAX_BYTES / 4);
  });

  it("gives the schema the last word: what the reader builds is checked by programImportSchema", () => {
    const read = readRoutineMarkdown(fixtureMd, "en");
    expect(read.ok).toBe(true);
    if (read.ok) expect(programImportSchema.safeParse(read.data).success).toBe(true);
  });
});

describe("the words", () => {
  it("has the same keys and the same placeholders in Spanish and in English", () => {
    expect(Object.keys(markdownMessages.es).sort()).toEqual(Object.keys(markdownMessages.en).sort());
    expect(Object.keys(markdownIssueMessages.es).sort()).toEqual(Object.keys(markdownIssueMessages.en).sort());
    const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    for (const key of Object.keys(markdownMessages.es) as (keyof typeof markdownMessages.es)[]) expect(holes(markdownMessages.es[key]), key).toEqual(holes(markdownMessages.en[key]));
  });

  it("words only schema codes that exist", () => {
    for (const code of Object.keys(markdownIssueMessages.es)) expect(Object.keys(importMessages.es)).toContain(code);
  });
});
