import type { ProgramImport } from "./program-import";
import { PROGRAM_IMPORT_MAX_BYTES, programImportSchema, stripUnsafeCharacters, utf8Length } from "./program-import";
import { placeKey, readRoutineMarkdown } from "./program-import-markdown";
import { markdownIssueMessages } from "./program-import-markdown-messages";

// Reads the text of a routine file (JSON or markdown, told apart by the first character) into the canonical model, with a problem
// per line in Spanish or English. A JSON text is only ever parsed as data, a markdown text is read line by line (ADR 0016, 0018): nothing from the file is evaluated, executed or fetched, and the limits are checked
// before the work grows (size first, then depth, then the schema with its caps).

export type ImportLocale = "es" | "en";

/** One problem of the file. `line` is the line of the text where the value is, null when it cannot be told. */
export type ImportIssue = { line: number | null; path: string; message: string };

export type ParseOutcome = { ok: true; doc: ProgramImport } | { ok: false; errors: ImportIssue[]; truncated: number };

/** The most problems shown at once. Fixing the first ones usually clears the rest. */
export const MAX_IMPORT_ISSUES = 30;
/** Objects and lists nested deeper than this are refused. The format needs 9 levels. */
export const MAX_IMPORT_DEPTH = 14;

type Values = Record<string, string | number>;

const messages = {
  es: {
    fileTooLarge: "El archivo pesa {size} KB y el límite es {max} KB",
    empty: "El archivo está vacío",
    notJson: "El archivo no es JSON válido, revisa comas, comillas y llaves cerca de esta línea",
    tooDeep: "El archivo tiene listas u objetos anidados a más de {max} niveles",
    notObject: "El archivo debe ser un objeto JSON, con llaves {}",
    typeText: "texto",
    typeNumber: "número",
    typeInteger: "número entero",
    typeBoolean: "verdadero o falso",
    typeArray: "lista",
    typeObject: "objeto",
    typeOther: "otro tipo de valor",
    expected: "Se esperaba {type}",
    tooBigString: "Máximo {max} caracteres",
    tooBigNumber: "El máximo es {max}",
    tooBigArray: "Máximo {max} elementos",
    tooSmallString: "Mínimo {min} caracteres, no puede estar vacío",
    tooSmallNumber: "El mínimo es {min}",
    tooSmallArray: "Mínimo {min} elementos",
    oneOf: "Debe ser uno de: {values}",
    unknownField: "Campo desconocido: {keys}",
    badFormat: "Formato no válido, usa minúsculas, números y guiones",
    invalid: "Valor no válido",
    unsafe_text: "El texto tiene caracteres que no se aceptan (de control o que cambian el orden del texto)",
    sets_reps_together: "sets y reps van juntos",
    step_empty: "Un paso necesita sets y reps, o un texto",
    line_needs_exercise: "Cada ejercicio necesita exercise (el slug de la biblioteca) o name (su nombre)",
    line_needs_one_source: "Cada ejercicio necesita exactamente uno de progression (una tabla por semana) y fixed (igual todas las semanas)",
    bar_needs_total: "barKg solo va con loadRule total y una carga que no sea de peso corporal",
    name_unreadable: "El nombre necesita letras o números",
    table_name_spaces: "El nombre de la tabla no puede empezar ni terminar con espacios",
    table_name_reserved: "Nombre de tabla reservado",
    reservedKey: "El nombre __proto__ no se acepta en ningún lugar del archivo",
    one_per_week: "Necesita {count} entradas, una por semana",
    phase_reversed: "firstWeek es posterior a lastWeek",
    phase_after_last_week: "La fase termina después de la última semana ({weeks})",
    phase_gap: "Debe empezar en la semana {week}, las fases van en orden sin huecos ni solapes",
    phases_cover: "Las fases deben cubrir todas las semanas hasta la {weeks}",
    week_after_last: "La semana es posterior a la última de la rutina ({weeks})",
    weeks_repeated: "Una semana está repetida",
    reps_reversed: "El mínimo es mayor que el máximo",
    reps_above_ceiling: "Por encima de {ceiling} para {measure}. Si es tiempo o distancia, escribe measure: seconds o meters en el ejercicio",
    needs_percent: "Con loadType percent_1rm hace falta percent1rm",
    needs_fixed_kg: "Con loadType fixed_kg hace falta fixedKg",
    needs_rpe: "Con loadType rpe hace falta rpe",
    unknown_progression: "No existe la tabla de progresión \"{name}\"",
    same_weekday: "Dos sesiones el mismo día de la semana",
    too_many_lines: "La rutina tiene {lines} líneas y el límite es {max}",
    group_label_bad: "La etiqueta de un grupo es una sola letra mayúscula, de la A a la Z",
    group_label_twice: "El grupo {label} está declarado dos veces en el bloque",
    group_undeclared: "El grupo {label} no está declarado en groups de este bloque",
    group_too_small: "El grupo {label} necesita al menos dos ejercicios y tiene {count}",
    group_too_big: "El grupo {label} tiene más de {max} ejercicios",
    group_not_consecutive: "Los ejercicios del grupo {label} deben ir seguidos, esta línea está en medio",
    group_line_skipped: "Un ejercicio del grupo {label} no se hace en la semana {week}, un grupo no puede quedar incompleto",
    group_line_rest: "Un ejercicio dentro del grupo {label} no tiene descanso propio: el grupo tiene un solo descanso al terminar cada ronda (restSeconds del grupo)",
    group_sets_differ: "Las series de un ejercicio del grupo {label} son las rondas del grupo ({rounds})",
  },
  en: {
    fileTooLarge: "The file is {size} KB and the limit is {max} KB",
    empty: "The file is empty",
    notJson: "The file is not valid JSON, check commas, quotes and braces near this line",
    tooDeep: "The file has lists or objects nested more than {max} levels deep",
    notObject: "The file must be a JSON object, with braces {}",
    typeText: "text",
    typeNumber: "a number",
    typeInteger: "a whole number",
    typeBoolean: "true or false",
    typeArray: "a list",
    typeObject: "an object",
    typeOther: "another kind of value",
    expected: "Expected {type}",
    tooBigString: "At most {max} characters",
    tooBigNumber: "The maximum is {max}",
    tooBigArray: "At most {max} items",
    tooSmallString: "At least {min} characters, it cannot be empty",
    tooSmallNumber: "The minimum is {min}",
    tooSmallArray: "At least {min} items",
    oneOf: "Must be one of: {values}",
    unknownField: "Unknown field: {keys}",
    badFormat: "Not a valid format, use lowercase letters, numbers and dashes",
    invalid: "Not a valid value",
    unsafe_text: "The text has characters that are not accepted (control characters or ones that reorder text)",
    sets_reps_together: "sets and reps go together",
    step_empty: "A step needs sets and reps, or a text",
    line_needs_exercise: "Every exercise needs exercise (the slug of the library) or name (its name)",
    line_needs_one_source: "Every exercise needs exactly one of progression (a table with one step per week) and fixed (the same every week)",
    bar_needs_total: "barKg only goes with loadRule total and a load that is not bodyweight",
    name_unreadable: "The name needs letters or numbers",
    table_name_spaces: "The table name cannot start or end with spaces",
    table_name_reserved: "Reserved table name",
    reservedKey: "The name __proto__ is not accepted anywhere in the file",
    one_per_week: "Needs {count} entries, one per week",
    phase_reversed: "firstWeek is after lastWeek",
    phase_after_last_week: "The phase ends after the last week ({weeks})",
    phase_gap: "Must start at week {week}, phases are in order with no gap or overlap",
    phases_cover: "Phases must cover every week up to {weeks}",
    week_after_last: "The week is after the last week of the routine ({weeks})",
    weeks_repeated: "A week is listed twice",
    reps_reversed: "The minimum is above the maximum",
    reps_above_ceiling: "Above {ceiling} for {measure}. If it is time or distance, write measure: seconds or meters on the exercise",
    needs_percent: "With loadType percent_1rm, percent1rm is required",
    needs_fixed_kg: "With loadType fixed_kg, fixedKg is required",
    needs_rpe: "With loadType rpe, rpe is required",
    unknown_progression: "There is no progression table \"{name}\"",
    same_weekday: "Two sessions on the same weekday",
    too_many_lines: "The routine has {lines} lines and the limit is {max}",
    group_label_bad: "The label of a group is one capital letter, from A to Z",
    group_label_twice: "The group {label} is declared twice in the block",
    group_undeclared: "The group {label} is not declared in groups of this block",
    group_too_small: "The group {label} needs at least two exercises and has {count}",
    group_too_big: "The group {label} has more than {max} exercises",
    group_not_consecutive: "The exercises of the group {label} must be one after another, this line is in the middle",
    group_line_skipped: "An exercise of the group {label} is not done in week {week}, a group cannot be left incomplete",
    group_line_rest: "An exercise inside the group {label} has no rest of its own: the group has one rest after each round (restSeconds of the group)",
    group_sets_differ: "The sets of an exercise in the group {label} are the rounds of the group ({rounds})",
  },
} as const;

type MessageKey = keyof (typeof messages)["es"];

/** The text of a problem in the language of the person. Exported so tests can check that both languages have the same keys. */
export const importMessages = messages;

function say(locale: ImportLocale, key: MessageKey, values: Values = {}): string {
  return messages[locale][key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));
}

/** A value of the file shown inside a message: short and on one line. It is still plain text, the screen escapes it. */
function shown(value: unknown): string {
  const text = stripUnsafeCharacters(typeof value === "string" ? value : String(value));
  const single = text.replace(/\s+/g, " ");
  return single.length > 40 ? `${single.slice(0, 40)}...` : single;
}

/** `sessions[0].sections[1].name`, the way a person reads a place in the file */
export function formatPath(path: readonly (string | number | symbol)[]): string {
  let out = "";
  for (const part of path) {
    if (typeof part === "number") out += `[${part}]`;
    else out += out ? `.${stripUnsafeCharacters(String(part))}` : stripUnsafeCharacters(String(part));
  }
  return out || "(file)";
}

// ---------- where in the text ----------

/** Nesting depth of the text, counted without parsing it, so a hostile file never reaches the parser. Strings are skipped. */
export function nestingDepth(source: string): number {
  let depth = 0;
  let deepest = 0;
  let inString = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (inString) {
      if (char === "\\") i++;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === "{" || char === "[") {
      depth++;
      if (depth > deepest) deepest = depth;
    } else if (char === "}" || char === "]") depth--;
  }
  return deepest;
}

/**
 * The line (1 based) where each value and each key of a JSON text starts, by path. The text must already be valid JSON and not
 * too deep. It reads the characters, it evaluates nothing.
 */
export function locateLines(source: string): Map<string, number> {
  const lines = new Map<string, number>();
  let pos = 0;
  let line = 1;
  const keyOf = (path: string[]) => path.join("\u0001");

  const skipSpace = () => {
    while (pos < source.length) {
      const char = source[pos];
      if (char === "\n") line++;
      else if (char !== " " && char !== "\t" && char !== "\r") return;
      pos++;
    }
  };
  const readString = (): string => {
    const start = pos;
    pos++;
    while (pos < source.length && source[pos] !== '"') {
      if (source[pos] === "\\") pos++;
      pos++;
    }
    pos++;
    return JSON.parse(source.slice(start, pos)) as string;
  };
  const value = (path: string[]): void => {
    skipSpace();
    const key = keyOf(path);
    if (!lines.has(key)) lines.set(key, line);
    const char = source[pos];
    if (char === "{") {
      pos++;
      skipSpace();
      if (source[pos] === "}") return void pos++;
      for (;;) {
        skipSpace();
        const startLine = line;
        const name = readString();
        const memberPath = [...path, name];
        if (!lines.has(keyOf(memberPath))) lines.set(keyOf(memberPath), startLine);
        skipSpace();
        pos++; // the colon
        value(memberPath);
        skipSpace();
        if (source[pos] === ",") pos++;
        else break;
      }
      skipSpace();
      pos++; // the closing brace
    } else if (char === "[") {
      pos++;
      skipSpace();
      if (source[pos] === "]") return void pos++;
      let index = 0;
      for (;;) {
        value([...path, String(index++)]);
        skipSpace();
        if (source[pos] === ",") pos++;
        else break;
      }
      skipSpace();
      pos++; // the closing bracket
    } else if (char === '"') readString();
    else while (pos < source.length && !",]} \t\r\n".includes(source[pos] ?? "")) pos++;
  };
  value([]);
  return lines;
}

export function lineOf(lines: Map<string, number>, path: readonly (string | number | symbol)[]): number | null {
  const parts = path.map(String);
  for (let length = parts.length; length >= 0; length--) {
    const found = lines.get(parts.slice(0, length).join("\u0001"));
    if (found !== undefined) return found;
  }
  return null;
}

/**
 * The position of the first character where a text stops being valid JSON, or null when it is valid. The error of JSON.parse does
 * not always say where, and a person needs the line. The text must not be deeper than MAX_IMPORT_DEPTH.
 */
export function jsonErrorPosition(source: string): number | null {
  let pos = 0;
  const step = (): true => {
    pos++;
    return true;
  };
  const space = () => {
    while (pos < source.length && " \t\r\n".includes(source[pos] ?? "x")) pos++;
  };
  const literal = (word: string) => {
    if (!source.startsWith(word, pos)) return false;
    pos += word.length;
    return true;
  };
  const string = (): boolean => {
    pos++;
    while (pos < source.length) {
      const char = source[pos] ?? "";
      if (char === '"') return step();
      if (char < " ") return false;
      if (char === "\\") {
        const next = source[pos + 1] ?? "";
        if (next === "u") {
          if (!/^[0-9a-fA-F]{4}$/.test(source.slice(pos + 2, pos + 6))) return false;
          pos += 6;
          continue;
        }
        if (!'"\\/bfnrt'.includes(next) || next === "") return false;
        pos += 2;
        continue;
      }
      pos++;
    }
    return false;
  };
  const number = () => {
    const match = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(source.slice(pos, pos + 64));
    if (!match) return false;
    pos += match[0].length;
    return true;
  };
  const value = (): boolean => {
    space();
    const char = source[pos];
    if (char === "{") {
      pos++;
      space();
      if (source[pos] === "}") return step();
      for (;;) {
        space();
        if (source[pos] !== '"' || !string()) return false;
        space();
        if (source[pos] !== ":") return false;
        pos++;
        if (!value()) return false;
        space();
        if (source[pos] === ",") {
          pos++;
          continue;
        }
        if (source[pos] === "}") return step();
        return false;
      }
    }
    if (char === "[") {
      pos++;
      space();
      if (source[pos] === "]") return step();
      for (;;) {
        if (!value()) return false;
        space();
        if (source[pos] === ",") {
          pos++;
          continue;
        }
        if (source[pos] === "]") return step();
        return false;
      }
    }
    if (char === '"') return string();
    if (char === "t") return literal("true");
    if (char === "f") return literal("false");
    if (char === "n") return literal("null");
    return number();
  };
  if (!value()) return pos;
  space();
  return pos < source.length ? pos : null;
}

/** Line and column (1 based) of a character position, for the error of the JSON parser. */
function positionToLine(source: string, position: number): number {
  let line = 1;
  for (let i = 0; i < Math.min(position, source.length); i++) if (source[i] === "\n") line++;
  return line;
}

// ---------- issues in words ----------

type ZodLikeIssue = {
  code: string;
  path: readonly (string | number | symbol)[];
  message?: string;
  expected?: string;
  origin?: string;
  maximum?: number | bigint;
  minimum?: number | bigint;
  values?: readonly unknown[];
  keys?: readonly string[];
  params?: Record<string, unknown>;
};

function typeWord(locale: ImportLocale, expected: string | undefined): string {
  switch (expected) {
    case "string":
      return say(locale, "typeText");
    case "number":
    case "float":
      return say(locale, "typeNumber");
    case "int":
    case "integer":
      return say(locale, "typeInteger");
    case "boolean":
      return say(locale, "typeBoolean");
    case "array":
    case "tuple":
      return say(locale, "typeArray");
    case "object":
    case "record":
      return say(locale, "typeObject");
    default:
      return say(locale, "typeOther");
  }
}

function describe(issue: ZodLikeIssue, locale: ImportLocale, markdown = false): string {
  switch (issue.code) {
    case "invalid_type":
      return say(locale, "expected", { type: typeWord(locale, issue.expected) });
    case "too_big": {
      const key = issue.origin === "string" ? "tooBigString" : issue.origin === "array" ? "tooBigArray" : "tooBigNumber";
      return say(locale, key, { max: String(issue.maximum ?? "") });
    }
    case "too_small": {
      const key = issue.origin === "string" ? "tooSmallString" : issue.origin === "array" ? "tooSmallArray" : "tooSmallNumber";
      return say(locale, key, { min: String(issue.minimum ?? "") });
    }
    case "invalid_value":
      return say(locale, "oneOf", { values: (issue.values ?? []).slice(0, 12).map(shown).join(", ") });
    case "unrecognized_keys":
      return say(locale, "unknownField", { keys: (issue.keys ?? []).slice(0, 5).map(shown).join(", ") });
    case "invalid_format":
      return say(locale, "badFormat");
    case "custom": {
      const code = issue.params?.code;
      const values: Values = {};
      for (const [name, item] of Object.entries(issue.params ?? {})) if (typeof item === "string" || typeof item === "number") values[name] = item;
      const worded = markdown && typeof code === "string" ? (markdownIssueMessages[locale] as Record<string, string>)[code] : undefined;
      if (worded !== undefined) return worded.replace(/\{(\w+)\}/g, (_, name: string) => shown(values[name] ?? ""));
      if (typeof code === "string" && code in messages.es) {
        const safeValues: Values = {};
        for (const [name, item] of Object.entries(values)) safeValues[name] = typeof item === "string" ? shown(item) : item;
        return say(locale, code as MessageKey, safeValues);
      }
      return say(locale, "invalid");
    }
    default:
      return say(locale, "invalid");
  }
}

/** The key to show for an unknown field is the place of that field, so the line points to it. */
function issuePath(issue: ZodLikeIssue): readonly (string | number | symbol)[] {
  return issue.code === "unrecognized_keys" && issue.keys?.[0] !== undefined ? [...issue.path, issue.keys[0]] : issue.path;
}

// ---------- the parser ----------

/** The problems of a document that was read but does not follow the schema, each with the line where it is */
function schemaOutcome(data: unknown, linesOf: () => Map<string, number>, locale: ImportLocale, markdown?: { labels: Map<string, string> }): ParseOutcome {
  const result = programImportSchema.safeParse(data);
  if (result.success) return { ok: true, doc: result.data };

  const lines = linesOf();
  const seen = new Set<string>();
  const errors: ImportIssue[] = [];
  for (const issue of result.error.issues as ZodLikeIssue[]) {
    const path = issuePath(issue);
    const message = describe(issue, locale, markdown !== undefined);
    const place = markdown ? placeOf(markdown.labels, path) : formatPath(path);
    const key = `${formatPath(path)}\u0001${message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    errors.push({ line: lineOf(lines, path), path: place, message });
  }
  errors.sort((a, b) => (a.line ?? Number.MAX_SAFE_INTEGER) - (b.line ?? Number.MAX_SAFE_INTEGER));
  return { ok: false, errors: errors.slice(0, MAX_IMPORT_ISSUES), truncated: Math.max(0, errors.length - MAX_IMPORT_ISSUES) };
}

/** The place of a value the way the markdown file names it: the day, the block and the exercise, or the table and its row */
function placeOf(labels: Map<string, string>, path: readonly (string | number | symbol)[]): string {
  const found: string[] = [];
  for (let length = 1; length <= path.length; length++) {
    const name = labels.get(placeKey(path.slice(0, length)));
    if (name !== undefined) found.push(name);
  }
  if (path[0] === "progressions" && typeof path[2] === "number") found.push(`#${path[2] + 1}`);
  return found.length > 0 ? found.join(" / ") : formatPath(path);
}

/**
 * Reads the text of a file into the canonical model. A text that starts with { (or [) is JSON, anything else is markdown. It checks
 * the size, the structure and the schema, in that order, and it answers with every problem it found (up to 30) and the line
 * where each one is.
 */
export function parseRoutineText(source: string, locale: ImportLocale): ParseOutcome {
  const fail = (message: string, line: number | null = null, path = "(file)"): ParseOutcome => ({ ok: false, errors: [{ line, path, message }], truncated: 0 });

  const bytes = utf8Length(source);
  if (bytes > PROGRAM_IMPORT_MAX_BYTES) return fail(say(locale, "fileTooLarge", { size: Math.ceil(bytes / 1000), max: Math.floor(PROGRAM_IMPORT_MAX_BYTES / 1000) }));
  // A byte order mark in front of the text is not part of the data
  const text = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  if (text.trim() === "") return fail(say(locale, "empty"));

  const first = text.trimStart()[0];
  if (first !== "{" && first !== "[") {
    const read = readRoutineMarkdown(text, locale);
    if (!read.ok) return { ok: false, errors: read.errors.slice(0, MAX_IMPORT_ISSUES), truncated: read.truncated + Math.max(0, read.errors.length - MAX_IMPORT_ISSUES) };
    return schemaOutcome(read.data, () => read.lines, locale, { labels: read.labels });
  }

  if (nestingDepth(text) > MAX_IMPORT_DEPTH) return fail(say(locale, "tooDeep", { max: MAX_IMPORT_DEPTH }));

  let data: unknown;
  let reserved = false;
  try {
    // JSON.parse makes an own property of a key called __proto__, and zod would drop it without a word. It is refused instead
    data = JSON.parse(text, (key, value: unknown) => {
      if (key === "__proto__") reserved = true;
      return value;
    });
  } catch {
    // The message of the parser may quote the text of the file and does not always say where, so the position is found here
    const position = jsonErrorPosition(text);
    return fail(say(locale, "notJson"), position === null ? null : positionToLine(text, position));
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return fail(say(locale, "notObject"), 1);
  if (reserved) return fail(say(locale, "reservedKey"), positionToLine(text, Math.max(0, text.indexOf('"__proto__"'))));

  return schemaOutcome(data, () => locateLines(text), locale);
}
