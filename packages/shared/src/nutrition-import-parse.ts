import {
  codeOfIssue,
  NUTRITION_IMPORT_LIMITS,
  nutritionImportSchema,
  pathOfIssue,
  type NutritionImport,
  type NutritionImportCode,
  type NutritionImportIssue,
} from "./nutrition-import";
import { readNutritionMarkdown } from "./nutrition-import-markdown";
import { jsonErrorPosition, lineOf, nestingDepth } from "./program-import-parse";
import { utf8Length } from "./program-import";

// Reads the text of a nutrition file (JSON or markdown) into the canonical model (issue 211, ADR 0030). `{` as the first character is JSON, anything else
// is markdown. The order is the cheap checks first: size in bytes, byte order mark, empty, number of lines, nesting depth, then the parse, the reserved and
// repeated keys, and the schema. Nothing from the file is evaluated, executed, fetched or rendered. An error carries a line and a code, never the text.

/** The most problems shown at once. Fixing the first ones usually clears the rest */
export const MAX_NUTRITION_IMPORT_ISSUES = 30;

/** `lineOf` finds the line of a place of the document (by its path), for the problems that are found after the parse, such as a portion an own food does not have */
export type NutritionParseOutcome = { ok: true; doc: NutritionImport; lineOf: (path: readonly (string | number)[]) => number | null } | { ok: false; errors: NutritionImportIssue[]; truncated: number };

const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const fail = (code: NutritionImportCode, line: number | null = null): NutritionParseOutcome => ({ ok: false, errors: [{ line, code, path: "" }], truncated: 0 });

function lineAt(text: string, position: number): number {
  let line = 1;
  for (let i = 0; i < Math.min(position, text.length); i++) {
    const char = text[i];
    if (char === "\n") line++;
    else if (char === "\r" && text[i + 1] !== "\n") line++;
  }
  return line;
}

/** The number of lines, counting a lone carriage return as a line break too, stopping as soon as the limit is passed */
function countLines(text: string, limit: number): number {
  let lines = 1;
  for (let i = 0; i < text.length; i++) {
    const char = text.charCodeAt(i);
    if (char === 10 || (char === 13 && text.charCodeAt(i + 1) !== 10)) {
      lines++;
      if (lines > limit) return lines;
    }
  }
  return lines;
}

type Scan = { lines: Map<string, number>; duplicateLine: number | null };

/**
 * The line (1 based) where each value and key of a JSON text starts, by path, and the line of the first key that an object repeats (JSON.parse keeps the last
 * one without a word, and a repeated key in a health file is a mistake to show). The text must already be valid JSON and not too deep. It reads
 * characters, it evaluates nothing.
 */
export function scanJson(source: string): Scan {
  const lines = new Map<string, number>();
  let duplicateLine: number | null = null;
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
      const names = new Set<string>();
      for (;;) {
        skipSpace();
        const startLine = line;
        const name = readString();
        if (names.has(name) && duplicateLine === null) duplicateLine = startLine;
        names.add(name);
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
  return { lines, duplicateLine };
}

type ZodLikeIssue = Parameters<typeof codeOfIssue>[0];

function schemaOutcome(data: unknown, lineFor: (path: readonly (string | number | symbol)[]) => number | null): NutritionParseOutcome {
  const result = nutritionImportSchema.safeParse(data);
  if (result.success) return { ok: true, doc: result.data, lineOf: lineFor };
  const seen = new Set<string>();
  const errors: NutritionImportIssue[] = [];
  for (const issue of result.error.issues as unknown as ZodLikeIssue[]) {
    // An unknown key points at the key itself, but its name is never part of the issue
    const at = issue.code === "unrecognized_keys" && issue.keys?.[0] !== undefined ? [...issue.path, issue.keys[0]] : issue.path;
    const code = codeOfIssue(issue);
    const path = pathOfIssue(issue.path);
    const line = lineFor(at);
    const key = `${path}\u0001${code}\u0001${line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    errors.push({ line, code, path });
  }
  errors.sort((a, b) => (a.line ?? Number.MAX_SAFE_INTEGER) - (b.line ?? Number.MAX_SAFE_INTEGER));
  return { ok: false, errors: errors.slice(0, MAX_NUTRITION_IMPORT_ISSUES), truncated: Math.max(0, errors.length - MAX_NUTRITION_IMPORT_ISSUES) };
}

/** Reads the text of a file. Pure: no locale, because the answer is codes and lines, and the screen words them */
export function parseNutritionText(source: string): NutritionParseOutcome {
  const bytes = utf8Length(source);
  if (bytes > NUTRITION_IMPORT_LIMITS.maxBytes) return fail("file_too_large");
  // A byte order mark in front of the text is not part of the data
  const text = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  if (text.trim() === "") return fail("file_empty");
  if (countLines(text, NUTRITION_IMPORT_LIMITS.maxLines) > NUTRITION_IMPORT_LIMITS.maxLines) return fail("too_many_lines");

  if (text.trimStart()[0] !== "{") {
    const read = readNutritionMarkdown(text);
    if (!read.ok) {
      const sorted = [...read.issues].sort((a, b) => (a.line ?? Number.MAX_SAFE_INTEGER) - (b.line ?? Number.MAX_SAFE_INTEGER));
      return { ok: false, errors: sorted.slice(0, MAX_NUTRITION_IMPORT_ISSUES), truncated: read.truncated + Math.max(0, sorted.length - MAX_NUTRITION_IMPORT_ISSUES) };
    }
    return schemaOutcome(read.data, (path) => lineOf(read.lines, path));
  }

  if (nestingDepth(text) > NUTRITION_IMPORT_LIMITS.maxDepth) return fail("json_too_deep");

  let data: unknown;
  let reserved = false;
  try {
    // JSON.parse makes an own property of a key called __proto__ and zod would drop it without a word, so the reserved keys are refused here
    data = JSON.parse(text, (key, value: unknown) => {
      if (RESERVED_KEYS.has(key)) reserved = true;
      return value;
    });
  } catch {
    // The message of the parser may quote the text of the file and does not always say where, so it is never used: the position is found here
    const position = jsonErrorPosition(text);
    return fail("json_syntax", position === null ? null : lineAt(text, position));
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return fail("json_not_object", 1);

  const scan = scanJson(text);
  if (reserved) {
    const found = /"(?:__proto__|constructor|prototype)"/.exec(text);
    return fail("reserved_key", found ? lineAt(text, found.index) : null);
  }
  if (scan.duplicateLine !== null) return fail("duplicate_key", scan.duplicateLine);

  return schemaOutcome(data, (path) => lineOf(scan.lines, path));
}
