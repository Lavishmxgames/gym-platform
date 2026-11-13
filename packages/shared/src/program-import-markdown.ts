import { hasUnsafeCharacters, IMPORT_LIMITS, stripUnsafeCharacters } from "./program-import";
import { GROUP_LABEL, GROUP_MAX_ROUNDS } from "./program-groups";
import type { MarkdownMessageKey } from "./program-import-markdown-messages";
import { fillMessage, markdownMessages } from "./program-import-markdown-messages";
import type { ImportIssue, ImportLocale } from "./program-import-parse";

// Reads a routine written in markdown into the same plain object that the JSON file holds, so `programImportSchema` is the one
// and only judge of what is valid (ADR 0018). Nothing is rendered, evaluated or fetched: the text is split into lines and every
// line is either a heading, a `key: value`, a list item or a table row, or it is an error. Prose is never guessed.
//
// Format (the full description is in docs/adr/0018-markdown-routine-format.md):
//   # Name of the routine              the only first level heading
//   goal: ...   weeks: 13               keys right after it
//   ## Phases | ## Weeks | ## Progressions   sections made of one pipe table each (progressions: one ### table per name)
//   ## Monday: Title                    a day, then `kind:` and `weeks:` keys
//   ### Block label                     a block, then `kind:`, `minutes:` and `weeks:` keys
//   * Name | 3 x 8-10 @ 70% | per side | unit: ... | cue: ...    an exercise, segments split by `|`
//
// Groups of exercises done back to back (superset, triset, circuit, issue 146, ADR 0022):
//   * group: A | rounds: 3 | rest: 90 s     declares the group A of the block (a list item whose first part is `group: A`)
//   * Row | 3 x 10 | group: A               an exercise of that group, the key `group:` goes with the letter
// The lines of a group are one after another in the block, in the order they are written (A1, A2). The reader only reads the
// shape; that a group has two lines, that they are consecutive and that the sets are the rounds is judged by the schema.

export const MAX_MARKDOWN_LINE = 4000;
const MAX_TABLE_ROWS = 60;
/** After this many problems the reader stops collecting, the screen shows 30 anyway */
const MAX_COLLECTED = 200;

export type MarkdownRead =
  | { ok: true; data: Record<string, unknown>; lines: Map<string, number>; labels: Map<string, string> }
  | { ok: false; errors: ImportIssue[]; truncated: number };

/** The key of a place of the document, the same way the JSON locator builds it */
export const placeKey = (path: readonly (string | number | symbol)[]): string => path.map(String).join("\u0001");

type Values = Record<string, string | number>;
type Rec = Record<string, unknown>;
type Path = (string | number)[];

const norm = (text: string): string => text.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** A value of the file inside a message: short, on one line and without unsafe characters */
function shown(value: string): string {
  const single = stripUnsafeCharacters(value).replace(/\s+/g, " ");
  return single.length > 40 ? `${single.slice(0, 40)}...` : single;
}

function aliasMap(table: Record<string, readonly string[]>): Map<string, string> {
  const map = new Map<string, string>();
  for (const [canonical, names] of Object.entries(table)) for (const name of [canonical, ...names]) map.set(norm(name), canonical);
  return map;
}

// Spanish names are accepted next to the English ones for headings, keys and column titles. Values such as kinds stay in English.
const WEEKDAYS = aliasMap({
  "1": ["monday", "lunes"],
  "2": ["tuesday", "martes"],
  "3": ["wednesday", "miercoles"],
  "4": ["thursday", "jueves"],
  "5": ["friday", "viernes"],
  "6": ["saturday", "sabado"],
  "7": ["sunday", "domingo"],
});
const SECTIONS = aliasMap({ phases: ["fases"], weeks: ["semanas"], progressions: ["progresiones"] });

const PREAMBLE_KEYS = aliasMap({ goal: ["objetivo"], weeks: ["semanas"], version: [] });
const SESSION_KEYS = aliasMap({ kind: ["tipo"], weeks: ["semanas"] });
const BLOCK_KEYS = aliasMap({ kind: ["tipo"], minutes: ["minutos", "duration", "duracion"], weeks: ["semanas"] });
const LINE_KEYS = aliasMap({
  unit: ["unidad"],
  cue: ["indicacion"],
  equipment: ["equipo"],
  bar: ["barra"],
  text: ["texto"],
  rest: ["descanso"],
  measure: ["medida"],
  load: ["carga"],
  rule: ["load rule", "regla"],
  group: ["grupo"],
});
const LINE_KEY_NAMES = "unit, cue, equipment, bar, text, rest, measure, load, rule, group";
const GROUP_KEYS = aliasMap({ rounds: ["rondas"], rest: ["descanso"] });

const PHASE_COLUMNS = aliasMap({ phase: ["name", "fase", "nombre"], kind: ["tipo"], weeks: ["semanas"] });
const WEEK_COLUMNS = aliasMap({
  week: ["semana"],
  label: ["etiqueta", "dates", "fechas"],
  runKm: ["run km", "km", "carrera km"],
  core: ["core level", "nivel core"],
  note: ["notes", "nota", "notas"],
});
const STEP_COLUMNS = aliasMap({
  week: ["semana"],
  sets: ["series"],
  reps: ["repeticiones"],
  percent: ["%", "percent 1rm", "porcentaje"],
  kg: [],
  rpe: [],
  rest: ["descanso"],
  text: ["texto"],
});

const UNIT_REPS = new Set(["rep", "reps"]);
const UNIT_SECONDS = new Set(["s", "sec", "secs", "second", "seconds"]);
const UNIT_METERS = new Set(["m", "meter", "meters", "metre", "metres"]);

const THOUSANDS = /\d,\d{3}(?!\d)/;
// A dot allows up to 3 decimals, a comma up to 2: a comma and exactly 3 digits (1,234) could be a thousands separator, so it is refused
const NUMBER = /^\d{1,6}(?:\.\d{1,3}|,\d{1,2})?$/;
const INTEGER = /^\d{1,6}$/;
const toNumber = (text: string): number | null => (NUMBER.test(text) ? Number(text.replace(",", ".")) : null);
const toInt = (text: string): number | null => (INTEGER.test(text) ? Number(text) : null);

/** `90`, `90 s` or `3 min`, as seconds */
function toSeconds(text: string): number | null {
  const match = /^(\d{1,5})(?:[ \t]*([a-z]{1,7}))?$/i.exec(text);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = (match[2] ?? "").toLowerCase();
  if (unit === "" || UNIT_SECONDS.has(unit)) return amount;
  if (["m", "min", "mins", "minute", "minutes"].includes(unit)) return amount * 60;
  return null;
}

/** `8` or `6-8` */
function toReps(text: string): number | [number, number] | null {
  const match = /^(\d{1,4})(?:[ \t]*[-–][ \t]*(\d{1,4}))?$/.exec(text);
  if (!match) return null;
  return match[2] === undefined ? Number(match[1]) : [Number(match[1]), Number(match[2])];
}

/** Splits at the `|` that are not escaped as `\|`, and unescapes the others */
function splitSegments(text: string): string[] {
  const out: string[] = [];
  let current = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (char === "\\" && text[i + 1] === "|") {
      current += "|";
      i++;
    } else if (char === "|") {
      out.push(current.trim());
      current = "";
    } else current += char;
  }
  out.push(current.trim());
  return out;
}

/** The cells of a table row: the pieces between pipes, without the empty ones that the outer pipes leave */
function cellsOf(row: string): string[] {
  const out = splitSegments(row.trim());
  if (out[0] === "") out.shift();
  if (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out;
}

/** `key: value`, with the key made of letters and spaces. The value is everything after the first colon. */
function keyValue(text: string): { key: string; value: string } | null {
  const colon = text.indexOf(":");
  if (colon < 1 || colon > 30) return null;
  const key = text.slice(0, colon);
  if (!/^[\p{L} ]+$/u.test(key)) return null;
  return { key: norm(key), value: text.slice(colon + 1).trim() };
}

type Table = { header: number; columns: string[]; rows: { line: number; cells: string[] }[] };
type Step = Rec | null;
type Section = "start" | "preamble" | "phases" | "weeks" | "progressions" | "session" | "ignored";

export function readRoutineMarkdown(text: string, locale: ImportLocale): MarkdownRead {
  const rows = text.split(/\r\n|\r|\n/);
  const errors: ImportIssue[] = [];
  let collected = 0;
  let where = "";
  const say = (key: MarkdownMessageKey, values: Values = {}) => fillMessage(markdownMessages[locale][key], values);
  const fail = (line: number, key: MarkdownMessageKey, values: Values = {}, place = where) => {
    collected++;
    if (errors.length < MAX_COLLECTED) errors.push({ line, path: place || "(file)", message: say(key, values) });
  };

  const lines = new Map<string, number>();
  const labels = new Map<string, string>();
  const at = (path: Path, line: number) => {
    const key = placeKey(path);
    if (!lines.has(key)) lines.set(key, line);
  };
  const label = (path: Path, name: string) => labels.set(placeKey(path), shown(name));

  // ----- state -----
  const data: Rec = { version: 1 };
  const sessions: Rec[] = [];
  const phases: Rec[] = [];
  const progressions = new Map<string, { steps: Step[]; loadKinds: Set<string> }>();
  const tableUses: { node: Rec; name: string; line: number; place: string }[] = [];
  let weeks: number | null = null;
  let titleLine = 0;
  let section: Section = "start";
  const seenSections = new Set<string>();
  const preambleKeys = new Set<string>();
  let sessionKeys = new Set<string>();
  let blockKeys = new Set<string>();
  let session: Rec | null = null;
  let block: Rec | null = null;
  let blockLine = 0;
  let blockHasLines = false;
  let tableName: string | null = null;
  let tableDone = false;
  let preambleDone = false;

  const sessionPath = (): Path => ["sessions", sessions.length - 1];
  const blockPath = (): Path => [...sessionPath(), "sections", ((session?.sections as unknown[] | undefined)?.length ?? 1) - 1];

  const finishPreamble = (line: number) => {
    if (preambleDone) return;
    preambleDone = true;
    if (weeks === null && !preambleKeys.has("weeks")) fail(line, "missingKey", { key: "weeks" }, "");
  };
  const closeBlock = () => {
    if (block && !("kind" in block)) fail(blockLine, "missingKey", { key: "kind" });
    block = null;
    blockKeys = new Set();
    blockHasLines = false;
  };
  const closeSection = () => {
    closeBlock();
    session = null;
    sessionKeys = new Set();
    tableName = null;
    tableDone = false;
  };

  // ----- weeks list: `1-3, 5, 7-9` -----
  const readWeeksList = (value: string, line: number): number[] | null => {
    const out: number[] = [];
    for (const raw of value.split(",")) {
      const match = /^(\d{1,3})(?:[ \t]*[-–][ \t]*(\d{1,3}))?$/.exec(raw.trim());
      const from = match ? Number(match[1]) : 0;
      const to = match ? Number(match[2] ?? match[1]) : 0;
      if (!match || from < 1 || to > IMPORT_LIMITS.weeks || from > to) {
        fail(line, "badWeeksList", { value: shown(value), max: IMPORT_LIMITS.weeks });
        return null;
      }
      for (let week = from; week <= to; week++) out.push(week);
    }
    return out;
  };

  // ----- tables -----
  const readTable = (start: number, end: number, columnMap: Map<string, string>, required: string[], names: string): Table | null => {
    // A line that was already rejected (unsafe characters, too long) is not read again
    if (skip[start]) return null;
    const columns: string[] = [];
    let bad = false;
    for (const title of cellsOf(rows[start]!)) {
      const canonical = columnMap.get(norm(title));
      if (!canonical) {
        fail(start + 1, "tableColumnUnknown", { name: shown(title), allowed: names });
        bad = true;
      } else if (columns.includes(canonical)) {
        fail(start + 1, "tableColumnTwice", { name: shown(title) });
        bad = true;
      }
      columns.push(canonical ?? "");
    }
    for (const need of required) {
      if (!columns.includes(need)) {
        fail(start + 1, "tableColumnMissing", { name: need === "runKm" ? "run km" : need });
        bad = true;
      }
    }
    const separator = start + 1 < end && !skip[start + 1] ? rows[start + 1]!.trim() : "";
    if (!/^[|: \t-]+$/.test(separator) || !separator.includes("-")) {
      fail(Math.min(start + 2, rows.length), "tableNoSeparator");
      return null;
    }
    if (bad) return null;
    const body: Table["rows"] = [];
    for (let i = start + 2; i < end; i++) {
      if (skip[i]) continue;
      if (body.length >= MAX_TABLE_ROWS) {
        fail(i + 1, "tableRowsMax", { max: MAX_TABLE_ROWS });
        return null;
      }
      const cells = cellsOf(rows[i]!);
      if (cells.length !== columns.length) {
        fail(i + 1, "tableCells", { found: cells.length, expected: columns.length });
        continue;
      }
      body.push({ line: i + 1, cells });
    }
    return { header: start + 1, columns, rows: body };
  };

  const cellOf = (table: Table, row: Table["rows"][number], column: string): string => row.cells[table.columns.indexOf(column)] ?? "";
  const badCell = (line: number, column: string, expected: MarkdownMessageKey, value: string) =>
    THOUSANDS.test(value) ? fail(line, "commaAmbiguous", { value: shown(value) }) : fail(line, "badCell", { column, expected: say(expected), value: shown(value) });

  const weekCell = (table: Table, row: Table["rows"][number], seen: Set<number>): number | null => {
    const raw = cellOf(table, row, "week");
    const week = toInt(raw);
    if (week === null) {
      badCell(row.line, "week", "expectInteger", raw);
      return null;
    }
    if (weeks !== null && (week < 1 || week > weeks)) {
      fail(row.line, "weekOutOfRange", { week, weeks });
      return null;
    }
    if (seen.has(week)) {
      fail(row.line, "weekRepeated", { week });
      return null;
    }
    seen.add(week);
    return week;
  };

  const phasesTable = (start: number, end: number) => {
    const table = readTable(start, end, PHASE_COLUMNS, ["phase", "kind", "weeks"], "phase, kind, weeks");
    if (!table) return;
    at(["phases"], table.header);
    for (const row of table.rows) {
      const raw = cellOf(table, row, "weeks");
      const match = /^(\d{1,3})(?:[ \t]*[-–][ \t]*(\d{1,3}))?$/.exec(raw);
      if (!match) {
        fail(row.line, "phaseWeeks", { value: shown(raw) });
        continue;
      }
      const path: Path = ["phases", phases.length];
      phases.push({ name: cellOf(table, row, "phase"), kind: cellOf(table, row, "kind").toLowerCase(), firstWeek: Number(match[1]), lastWeek: Number(match[2] ?? match[1]) });
      at(path, row.line);
      label(path, cellOf(table, row, "phase"));
    }
  };

  const weeksTable = (start: number, end: number) => {
    const table = readTable(start, end, WEEK_COLUMNS, ["week"], "week, label, run km, core, note");
    if (!table || weeks === null) return;
    const count = weeks;
    const fields: [string, string][] = [["label", "weekLabels"], ["note", "weekNotes"], ["runKm", "weekRunKm"], ["core", "coreLevels"]];
    const lists = new Map<string, (string | number | null)[]>();
    for (const [column, field] of fields) {
      if (!table.columns.includes(column)) continue;
      lists.set(column, Array.from({ length: count }, () => null));
      at([field], table.header);
    }
    const seen = new Set<number>();
    for (const row of table.rows) {
      const week = weekCell(table, row, seen);
      if (week === null) continue;
      for (const [column, field] of fields) {
        const list = lists.get(column);
        if (!list) continue;
        const value = cellOf(table, row, column);
        at([field, week - 1], row.line);
        if (value === "") continue;
        if (column === "label" || column === "note") list[week - 1] = value;
        else {
          const parsed = column === "core" ? toInt(value) : toNumber(value);
          if (parsed === null) badCell(row.line, column === "runKm" ? "run km" : column, column === "core" ? "expectInteger" : "expectNumber", value);
          else list[week - 1] = parsed;
        }
      }
    }
    for (const [column, field] of fields) {
      const list = lists.get(column);
      if (list) data[field] = list;
    }
  };

  const progressionTable = (start: number, end: number, name: string) => {
    const table = readTable(start, end, STEP_COLUMNS, ["week"], "week, sets, reps, %, kg, rpe, rest, text");
    if (!table || weeks === null) return;
    const steps: Step[] = Array.from({ length: weeks }, () => null);
    const loadKinds = new Set<string>();
    const seen = new Set<number>();
    for (const row of table.rows) {
      const week = weekCell(table, row, seen);
      if (week === null) continue;
      at(["progressions", name, week - 1], row.line);
      const step: Rec = {};
      let invalid = false;
      for (const column of table.columns) {
        const raw = cellOf(table, row, column);
        if (column === "week" || raw === "") continue;
        const title = column === "percent" ? "%" : column;
        let ok = true;
        if (column === "sets") {
          const value = toInt(raw);
          if (value === null) ok = false;
          else step.sets = value;
          if (!ok) badCell(row.line, title, "expectInteger", raw);
        } else if (column === "reps") {
          const value = toReps(raw);
          if (value === null) ok = false;
          else step.reps = value;
          if (!ok) badCell(row.line, title, "expectReps", raw);
        } else if (column === "percent" || column === "kg") {
          const value = toNumber(raw.replace(column === "percent" ? /[ \t]*%$/ : /[ \t]*kg$/i, ""));
          if (value === null) ok = false;
          else {
            step[column === "percent" ? "percent1rm" : "fixedKg"] = value;
            loadKinds.add(column);
          }
          if (!ok) badCell(row.line, title, "expectNumber", raw);
        } else if (column === "rpe") {
          const value = toNumber(raw);
          if (value === null) ok = false;
          else {
            step.rpe = value;
            loadKinds.add("rpe");
          }
          if (!ok) badCell(row.line, title, "expectNumber", raw);
        } else if (column === "rest") {
          const value = toSeconds(raw);
          if (value === null) ok = false;
          else step.restSeconds = value;
          if (!ok) badCell(row.line, title, "expectDuration", raw);
        } else step.text = raw;
        if (!ok) invalid = true;
      }
      // A row with only the week is a week where the exercise is not done
      steps[week - 1] = invalid || Object.keys(step).length === 0 ? null : step;
    }
    progressions.set(name, { steps, loadKinds });
  };

  // ----- one exercise line -----
  const exerciseLine = (body: string, line: number) => {
    const segments = splitSegments(body);
    const first = segments[0] ?? "";
    if (first === "") return fail(line, "exerciseEmptyName");
    const node: Rec = {};
    const slug = /^`([^`]*)`$/.exec(first);
    if (slug) node.exercise = slug[1];
    else node.name = first;

    const step: Rec = {};
    let prescribed = false;
    let table: string | null = null;
    let inferred: string | null = null;
    let explicit: string | null = null;
    let keyMeasure: string | null = null;
    let unitMeasure: string | null = null;
    const used = new Set<string>();
    let problems = 0;
    const bad = (key: MarkdownMessageKey, values: Values = {}) => {
      problems++;
      fail(line, key, values);
    };

    for (const segment of segments.slice(1)) {
      if (segment === "") {
        bad("segmentUnknown", { value: "||" });
        continue;
      }
      if (norm(segment) === "per side" || norm(segment) === "por lado") {
        node.perSide = true;
        continue;
      }
      const pair = keyValue(segment);
      const key = pair ? LINE_KEYS.get(pair.key) : undefined;
      if (pair && key) {
        if (used.has(key)) {
          bad("keyTwice", { key });
          continue;
        }
        used.add(key);
        const value = pair.value;
        if (value === "") {
          bad("keyEmpty", { key });
          continue;
        }
        if (key === "group") {
          if (GROUP_LABEL.test(value)) node.group = value;
          else bad("groupLabelBad", { value: shown(value) });
        } else if (key === "unit" || key === "cue" || key === "equipment") node[key] = value;
        else if (key === "text") step.text = value;
        else if (key === "bar") {
          const kg = toNumber(value.replace(/[ \t]*kg$/i, ""));
          if (kg === null) bad(THOUSANDS.test(value) ? "commaAmbiguous" : "badNumber", { key, value: shown(value) });
          else node.barKg = kg;
        } else if (key === "rest") {
          const seconds = toSeconds(value);
          if (seconds === null) bad("badDuration", { key, expected: say("expectDuration"), value: shown(value) });
          else step.restSeconds = seconds;
        } else if (key === "measure") {
          const word = norm(value);
          keyMeasure = UNIT_REPS.has(word) || word === "repeticiones" ? "reps" : UNIT_SECONDS.has(word) || word === "segundos" ? "seconds" : UNIT_METERS.has(word) || word === "metros" ? "meters" : word;
        } else if (key === "load") {
          const word = norm(value);
          if (["percent", "percent_1rm", "%", "porcentaje"].includes(word)) explicit = "percent_1rm";
          else if (["kg", "fixed_kg", "fixed"].includes(word)) explicit = "fixed_kg";
          else if (word === "rpe") explicit = "rpe";
          else if (["bodyweight", "bw", "peso corporal"].includes(word)) explicit = "bodyweight";
          else bad("loadUnknown");
        } else node.loadRule = norm(value).replace(/ /g, "_");
        continue;
      }
      if (pair) {
        // Looks like `key: value` but the key is not one of ours
        bad("unknownKey", { key: shown(pair.key), allowed: LINE_KEY_NAMES });
        continue;
      }

      const tableMatch = /^(?:table|tabla)[ \t]+(\S.*)$/i.exec(segment);
      if (tableMatch) {
        if (prescribed) bad("prescriptionTwice");
        prescribed = true;
        table = tableMatch[1]!.trim();
        continue;
      }
      if (/^\d/.test(segment)) {
        if (prescribed) {
          bad("prescriptionTwice");
          continue;
        }
        prescribed = true;
        // 3 x 8-10 [unit] [@ load | + kg]
        const cut = segment.search(/[@+]/);
        const head = (cut < 0 ? segment : segment.slice(0, cut)).trim();
        const tail = cut < 0 ? "" : segment.slice(cut + 1).trim();
        const marker = cut < 0 ? "" : segment[cut]!;
        const match = /^(\d{1,3})[ \t]*[x×][ \t]*(\d{1,4})(?:[ \t]*[-–][ \t]*(\d{1,4}))?(?:[ \t]*([A-Za-z]{1,10}))?$/.exec(head);
        if (!match) {
          bad("segmentUnknown", { value: shown(segment) });
          continue;
        }
        step.sets = Number(match[1]);
        step.reps = match[3] === undefined ? Number(match[2]) : [Number(match[2]), Number(match[3])];
        const unit = (match[4] ?? "").toLowerCase();
        if (UNIT_REPS.has(unit)) unitMeasure = "reps";
        else if (UNIT_SECONDS.has(unit)) unitMeasure = "seconds";
        else if (UNIT_METERS.has(unit)) unitMeasure = "meters";
        else if (unit !== "") bad("badUnit", { value: shown(unit) });
        if (marker === "+") {
          const kg = /^(\d{1,4}(?:\.\d{1,3}|,\d{1,2})?)[ \t]*kg$/i.exec(tail);
          if (!kg) bad(THOUSANDS.test(tail) ? "commaAmbiguous" : "badLoad", { value: shown(tail) });
          else {
            step.fixedKg = Number(kg[1]!.replace(",", "."));
            inferred = "bodyweight";
          }
        } else if (marker === "@") {
          const percent = /^(\d{1,3}(?:\.\d{1,3}|,\d{1,2})?)[ \t]*%$/.exec(tail);
          const kg = /^(\d{1,4}(?:\.\d{1,3}|,\d{1,2})?)[ \t]*kg$/i.exec(tail);
          const rpe = /^rpe[ \t]*(\d{1,2}(?:[.,]\d)?)$/i.exec(tail);
          const word = norm(tail);
          if (percent) {
            step.percent1rm = Number(percent[1]!.replace(",", "."));
            inferred = "percent_1rm";
          } else if (kg) {
            step.fixedKg = Number(kg[1]!.replace(",", "."));
            inferred = "fixed_kg";
          } else if (rpe) {
            step.rpe = Number(rpe[1]!.replace(",", "."));
            inferred = "rpe";
          } else if (word === "bodyweight" || word === "bw") inferred = "bodyweight";
          else bad(THOUSANDS.test(tail) ? "commaAmbiguous" : "badLoad", { value: shown(tail) });
        }
        continue;
      }
      bad("segmentUnknown", { value: shown(segment) });
    }

    if (problems > 0) return;
    if (inferred !== null && explicit !== null && inferred !== explicit) return fail(line, "loadConflict");
    if (keyMeasure !== null && unitMeasure !== null && keyMeasure !== unitMeasure) return fail(line, "measureConflict");
    const loadType = explicit ?? inferred;
    if (loadType !== null) node.loadType = loadType;
    const measure = keyMeasure ?? unitMeasure;
    if (measure !== null) node.measure = measure;

    if (table !== null) {
      if (step.text !== undefined) return fail(line, "textWithTable");
      if (step.restSeconds !== undefined) return fail(line, "restWithTable");
      node.progression = table;
      tableUses.push({ node, name: table, line, place: where });
    } else {
      if (!prescribed && step.text === undefined) return fail(line, "noPrescription");
      node.fixed = step;
    }

    const exercises = (block?.exercises ?? []) as Rec[];
    const path: Path = [...blockPath(), "exercises", exercises.length];
    exercises.push(node);
    at(path, line);
    label(path, first);
  };

  // ----- the line that declares a group: `* group: A | rounds: 3 | rest: 90 s` -----
  const isGroupHeader = (body: string): boolean => {
    // A header is `group: A` (one capital letter) or a `group:` part followed by rounds or rest. Anything else that starts with
    // "group:" or "grupo:" is the name of an exercise, for example `* Grupo: Core | 3 x 10`
    const segments = splitSegments(body);
    const pair = keyValue(segments[0] ?? "");
    if (pair === null || LINE_KEYS.get(pair.key) !== "group") return false;
    if (GROUP_LABEL.test(pair.value)) return true;
    return segments.slice(1).some((segment) => {
      const other = keyValue(segment);
      return other !== null && GROUP_KEYS.has(other.key);
    });
  };
  const groupHeader = (body: string, line: number) => {
    const segments = splitSegments(body);
    const node: Rec = {};
    const letter = keyValue(segments[0]!)!.value;
    let problems = 0;
    const bad = (key: MarkdownMessageKey, values: Values = {}) => {
      problems++;
      fail(line, key, values);
    };
    if (!GROUP_LABEL.test(letter)) bad("groupLabelBad", { value: shown(letter) });
    else node.label = letter;
    const used = new Set<string>();
    for (const segment of segments.slice(1)) {
      const pair = segment === "" ? null : keyValue(segment);
      const key = pair ? GROUP_KEYS.get(pair.key) : undefined;
      if (!pair || !key) {
        bad("groupHeaderUnknown", { value: shown(segment === "" ? "||" : segment) });
        continue;
      }
      if (used.has(key)) {
        bad("keyTwice", { key });
        continue;
      }
      used.add(key);
      if (pair.value === "") {
        bad("keyEmpty", { key });
      } else if (key === "rounds") {
        const rounds = toInt(pair.value);
        if (rounds === null || rounds < 1 || rounds > GROUP_MAX_ROUNDS) bad("groupRoundsBad", { max: GROUP_MAX_ROUNDS, value: shown(pair.value) });
        else node.rounds = rounds;
      } else {
        const seconds = toSeconds(pair.value);
        if (seconds === null) bad("badDuration", { key, expected: say("expectDuration"), value: shown(pair.value) });
        else node.restSeconds = seconds;
      }
    }
    if (problems === 0 && node.rounds === undefined) bad("groupNeedsRounds");
    if (problems > 0 || !block) return;
    const groups = (block.groups ??= []) as Rec[];
    const path: Path = [...blockPath(), "groups", groups.length];
    groups.push(node);
    at(path, line);
    label(path, `group ${letter}`);
  };

  // ----- `key: value` lines of the preamble, a day and a block -----
  const keyLine = (text: string, lineNo: number): boolean => {
    const pair = keyValue(text);
    if (!pair) return false;
    const map = block ? BLOCK_KEYS : session ? SESSION_KEYS : section === "preamble" ? PREAMBLE_KEYS : null;
    if (!map) return false;
    const used = block ? blockKeys : session ? sessionKeys : preambleKeys;
    const key = map.get(pair.key);
    if (!key) {
      fail(lineNo, "unknownKey", { key: shown(pair.key), allowed: [...new Set(map.values())].join(", ") });
      return true;
    }
    if (block ? blockHasLines : session !== null && (session.sections as unknown[]).length > 0) {
      fail(lineNo, "keyTooLate");
      return true;
    }
    if (used.has(key)) {
      fail(lineNo, "keyTwice", { key });
      return true;
    }
    used.add(key);
    if (pair.value === "") {
      fail(lineNo, "keyEmpty", { key });
      return true;
    }
    const target: Rec = block ?? session ?? data;
    const base: Path = block ? blockPath() : session ? sessionPath() : [];
    const field = key === "minutes" ? "durationMinutes" : key;
    at([...base, field], lineNo);
    if (key === "goal") target.goal = pair.value;
    else if (key === "version") {
      if (pair.value !== "1") fail(lineNo, "versionBad");
    } else if (key === "weeks" && !block && !session) {
      const count = toInt(pair.value);
      if (count === null || count < 1 || count > IMPORT_LIMITS.weeks) fail(lineNo, "weeksRange", { max: IMPORT_LIMITS.weeks });
      else {
        weeks = count;
        data.weeks = count;
      }
    } else if (key === "weeks") {
      const list = readWeeksList(pair.value, lineNo);
      if (list) target.weeks = list;
    } else if (key === "minutes") {
      const minutes = toInt(pair.value);
      if (minutes === null) fail(lineNo, "badNumber", { key, value: shown(pair.value) });
      else target.durationMinutes = minutes;
    } else target[key] = pair.value.toLowerCase();
    return true;
  };

  // ----- the pass over the lines -----
  // Length and characters are checked on every line first, so nothing hostile reaches the rest of the reader
  const skip: boolean[] = rows.map((raw, index) => {
    if (raw.length > MAX_MARKDOWN_LINE) {
      fail(index + 1, "lineTooLong", { max: MAX_MARKDOWN_LINE }, "");
      return true;
    }
    if (hasUnsafeCharacters(raw)) {
      fail(index + 1, "unsafeChars", {}, "");
      return true;
    }
    return false;
  });

  for (let i = 0; i < rows.length; i++) {
    const lineNo = i + 1;
    if (skip[i]) continue;
    const raw = rows[i]!;
    const trimmed = raw.trim();
    if (trimmed === "") continue;
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      fail(lineNo, "fence");
      continue;
    }

    if (raw.startsWith("#")) {
      let level = 0;
      while (raw[level] === "#") level++;
      const rest = raw.slice(level);
      if (rest !== "" && rest[0] !== " " && rest[0] !== "\t") {
        fail(lineNo, "unknownLine");
        continue;
      }
      const title = rest.trim();
      if (level > 3) {
        fail(lineNo, "headingLevel");
        continue;
      }
      if (level === 1) {
        if (section !== "start") fail(lineNo, "titleTwice");
        else if (title === "") fail(lineNo, "noTitle");
        else {
          section = "preamble";
          titleLine = lineNo;
          data.name = title;
          at(["name"], lineNo);
        }
        continue;
      }
      if (section === "start") {
        fail(lineNo, "noTitle");
        section = "preamble";
      }
      if (level === 2) {
        closeSection();
        finishPreamble(lineNo);
        const colon = title.indexOf(":");
        const head = colon < 0 ? title : title.slice(0, colon);
        const named = colon < 0 ? SECTIONS.get(norm(head)) : undefined;
        const day = WEEKDAYS.get(norm(head));
        where = shown(title);
        if (named) {
          if (seenSections.has(named)) fail(lineNo, "sectionTwice", { name: shown(title) });
          seenSections.add(named);
          section = named as Section;
        } else if (day) {
          const dayTitle = colon < 0 ? "" : title.slice(colon + 1).trim();
          if (dayTitle === "") fail(lineNo, "sessionNeedsTitle");
          section = "session";
          session = { weekday: Number(day), title: dayTitle, sections: [] };
          sessions.push(session);
          at(sessionPath(), lineNo);
          label(sessionPath(), title);
        } else {
          // The content of an unknown section is left unread, so one mistake is one error
          fail(lineNo, "unknownSection", { name: shown(head) });
          section = "ignored";
        }
        continue;
      }
      // level 3
      if (section === "ignored") continue;
      if (section === "session" && session) {
        closeBlock();
        if (title === "") {
          fail(lineNo, "blockNeedsLabel");
          continue;
        }
        block = { label: title, exercises: [] };
        (session.sections as Rec[]).push(block);
        blockLine = lineNo;
        at(blockPath(), lineNo);
        label(blockPath(), title);
        where = `${where.split(" / ")[0]} / ${shown(title)}`;
        continue;
      }
      if (section === "progressions") {
        where = `${where.split(" / ")[0]} / ${shown(title)}`;
        tableName = null;
        tableDone = true;
        if (title === "") fail(lineNo, "tableNeedsName");
        else if (["__proto__", "constructor", "prototype"].includes(title)) fail(lineNo, "tableNameReserved", { name: shown(title) });
        else if (progressions.has(title)) fail(lineNo, "tableNameTwice", { name: shown(title) });
        else {
          tableName = title;
          tableDone = false;
          at(["progressions", title], lineNo);
          label(["progressions", title], title);
        }
        continue;
      }
      fail(lineNo, "blockOutside");
      continue;
    }

    if (section === "start") {
      // Anything before the title, such as a paragraph, is reported once and the rest is read as if the title was there
      fail(lineNo, "noTitle");
      section = "preamble";
      continue;
    }
    if (section === "ignored") continue;

    // A table: consecutive lines that start with a pipe
    if (trimmed.startsWith("|")) {
      let end = i;
      while (end < rows.length && rows[end]!.trim().startsWith("|")) end++;
      if (section === "phases" || section === "weeks") {
        if (tableDone) fail(lineNo, "tableTwice");
        else {
          if (section === "phases") phasesTable(i, end);
          else weeksTable(i, end);
          tableDone = true;
        }
      } else if (section === "progressions") {
        if (tableName === null) {
          if (!tableDone) fail(lineNo, "tableNeedsName");
        } else if (tableDone) fail(lineNo, "tableTwice");
        else {
          progressionTable(i, end, tableName);
          tableDone = true;
        }
      } else fail(lineNo, "tableOutside");
      i = end - 1;
      continue;
    }

    // An exercise
    if (/^[*+-][ \t]/.test(raw)) {
      if (!block) fail(lineNo, "bulletOutside");
      else {
        blockHasLines = true;
        const body = raw.slice(1).trim();
        if (isGroupHeader(body)) groupHeader(body, lineNo);
        else exerciseLine(body, lineNo);
      }
      continue;
    }
    if (/^[ \t]/.test(raw)) {
      fail(lineNo, "nestedList");
      continue;
    }

    if (keyLine(trimmed, lineNo)) continue;
    fail(lineNo, "unknownLine");
  }

  // The end of the file closes what is open
  finishPreamble(titleLine || 1);
  closeSection();
  if (sessions.length === 0 && collected === 0) fail(titleLine || 1, "noSessions", {}, "");

  // A line that uses a table takes the kind of load from the columns of that table, unless the line says it
  for (const use of tableUses) {
    const found = progressions.get(use.name);
    if (!found || use.node.loadType !== undefined) continue;
    if (found.loadKinds.size > 1) fail(use.line, "loadAmbiguous", { name: shown(use.name) }, use.place);
    else if (found.loadKinds.size === 1) use.node.loadType = found.loadKinds.has("percent") ? "percent_1rm" : found.loadKinds.has("kg") ? "fixed_kg" : "rpe";
  }

  if (collected > 0) {
    errors.sort((a, b) => (a.line ?? Number.MAX_SAFE_INTEGER) - (b.line ?? Number.MAX_SAFE_INTEGER));
    return { ok: false, errors, truncated: Math.max(0, collected - errors.length) };
  }

  if (phases.length > 0) data.phases = phases;
  data.sessions = sessions;
  data.progressions = Object.fromEntries([...progressions].map(([name, found]) => [name, found.steps]));
  return { ok: true, data, lines, labels };
}
