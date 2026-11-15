import { NUTRITION_IMPORT_LIMITS, type NutritionImportCode, type NutritionImportIssue } from "./nutrition-import";
import { hasUnsafeCharacters } from "./program-import";

// The markdown reader of the nutrition import (issue 211, ADR 0030 "Import format", the approach of ADR 0018). A small line reader, no library: a markdown
// library would render or interpret things (HTML, links, images) that this format never does. It builds the same plain object that JSON.parse would give,
// plus a map from each place of the object to its line, and nutritionImportSchema stays the only judge of what is valid. Every problem is a line and a code,
// never the text of the file. Spanish words are accepted next to the English ones, the values of enums stay in English.
//
// The five line shapes: a heading (#, ## or ###), a `key: value`, a list item (`*`, `-` or `+`), a table row (starts with `|`) and a blank line. Anything
// else is an error, prose is never interpreted or guessed. Lines up to 4000 characters, tables up to 60 rows, headings up to ###, no nested lists.

export type NutritionMarkdownRead = { ok: true; data: Record<string, unknown>; lines: Map<string, number> } | { ok: false; issues: NutritionImportIssue[]; truncated: number };

/** The reader stops collecting after this many problems; the screen shows 30 */
const COLLECT_MAX = 200;

const KEY_SEPARATOR = "\u0001";
const placeKey = (path: readonly (string | number)[]): string => path.join(KEY_SEPARATOR);

/** Lower case, no accents, single spaces: the way the words of the format are compared */
const word = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const WEEKDAYS: Record<string, number> = {
  monday: 1, lunes: 1, tuesday: 2, martes: 2, wednesday: 3, miercoles: 3, thursday: 4, jueves: 4, friday: 5, viernes: 5, saturday: 6, sabado: 6, sunday: 7, domingo: 7,
};
const EVERY_DAY = new Set(["every day", "everyday", "todos los dias", "cada dia"]);
const MEAL_WORDS: Record<string, string> = { breakfast: "breakfast", desayuno: "breakfast", lunch: "lunch", comida: "lunch", almuerzo: "lunch", dinner: "dinner", cena: "dinner", snack: "snack", colacion: "snack" };
const TARGETS_WORDS = new Set(["targets", "objetivos"]);
const FOODS_WORDS = new Set(["foods", "alimentos"]);

type ValueKey = "kcal" | "proteinG" | "carbsG" | "fatG";
const VALUE_WORDS: Record<string, ValueKey> = { kcal: "kcal", calorias: "kcal", calories: "kcal", protein: "proteinG", proteina: "proteinG", carbs: "carbsG", carbohidratos: "carbsG", carbohydrates: "carbsG", fat: "fatG", grasa: "fatG" };
const NOTES_WORDS = new Set(["notes", "notas"]);
const TEXT_WORDS = new Set(["text", "texto"]);

const TARGET_COLUMNS: Record<string, string> = { day: "day", dia: "day", ...VALUE_WORDS, water: "waterMl", agua: "waterMl" };
const FOOD_COLUMNS: Record<string, string> = { food: "name", alimento: "name", ...VALUE_WORDS, portions: "portions", porciones: "portions" };
const FOOD_VALUE_FIELD: Record<ValueKey, string> = { kcal: "kcalPer100g", proteinG: "proteinPer100g", carbsG: "carbsPer100g", fatG: "fatPer100g" };

const AMOUNT_UNITS: Record<string, string> = { g: "g", gr: "g", oz: "oz", ml: "ml", "fl oz": "fl_oz", floz: "fl_oz", cup: "cup_liquid", taza: "cup_liquid" };

type NumberRead = { ok: true; value: number } | { ok: false; code: NutritionImportCode };

/**
 * A number as written in a file. A comma or a dot is the decimal mark. A value has up to 2 decimals and an amount up to 3. An amount such as `1,500` is
 * refused as ambiguous (1.5 or 1500?), because a wrong guess about a quantity of food is worse than a refusal. Nothing else is a number: no sign, no
 * exponent, no thousands separator, no letters.
 */
export function readImportNumber(text: string, kind: "value" | "amount"): NumberRead {
  const match = (kind === "amount" ? /^(\d{1,6})(?:[.,](\d{1,3}))?$/ : /^(\d{1,5})(?:[.,](\d{1,2}))?$/).exec(text);
  if (!match) return { ok: false, code: "md_number_format" };
  const whole = match[1] ?? "";
  const decimals = match[2];
  if (kind === "amount" && decimals !== undefined && decimals.length === 3 && Number(whole) > 0 && whole.length <= 3) return { ok: false, code: "md_number_ambiguous" };
  return { ok: true, value: Number(decimals === undefined ? whole : `${whole}.${decimals}`) };
}

/** Splits at the `|` that are not written `\|`, and turns `\|` into `|` */
function splitCells(text: string): string[] {
  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i] ?? "";
    if (char === "\\" && text[i + 1] === "|") {
      current += "|";
      i++;
    } else if (char === "|") {
      cells.push(current.trim());
      current = "";
    } else current += char;
  }
  cells.push(current.trim());
  return cells;
}

type Table = { kind: "targets" | "foods"; columns: (string | null)[]; rows: number; headerLine: number; separatorSeen: boolean };

export function readNutritionMarkdown(text: string): NutritionMarkdownRead {
  const issues: NutritionImportIssue[] = [];
  let dropped = 0;
  const report = (line: number | null, code: NutritionImportCode, path = "") => {
    if (issues.length < COLLECT_MAX) issues.push({ line, code, path });
    else dropped += 1;
  };

  const data: Record<string, unknown> = { version: 1 };
  const lines = new Map<string, number>();
  const mark = (path: readonly (string | number)[], line: number) => {
    const key = placeKey(path);
    if (!lines.has(key)) lines.set(key, line);
  };

  const targets: Record<string, unknown>[] = [];
  const foods: Record<string, unknown>[] = [];
  const menu: { weekday?: number; meals: { meal: string; items: Record<string, unknown>[] }[] }[] = [];

  let section: "head" | "targets" | "foods" | "menu" | "unknown" = "head";
  let titleSeen = false;
  let stopped = false;
  let skipping = false;
  let table: Table | null = null;
  let day: (typeof menu)[number] | null = null;
  let meal: (typeof menu)[number]["meals"][number] | null = null;
  let dayIndex = -1;
  let mealIndex = -1;
  const headKeys = new Set<string>();

  const rawLines = text.split(/\r\n|\r|\n/);
  rawLines.forEach((rawLine, index) => {
    const line = index + 1;
    if (stopped || (!titleSeen && rawLine.trim() === "")) return;
    if (rawLine.length > NUTRITION_IMPORT_LIMITS.lineMax) return report(line, "line_too_long");
    if (hasUnsafeCharacters(rawLine)) return report(line, "text_unsafe");
    const trimmed = rawLine.trim();
    if (trimmed === "") {
      // A blank line ends a table
      table = null;
      return;
    }

    // The title: the first line of the file
    if (!titleSeen) {
      const title = /^#[ \t]+(.+)$/.exec(trimmed);
      if (!title) {
        stopped = true;
        return report(line, "md_missing_title");
      }
      titleSeen = true;
      data.name = (title[1] ?? "").trim();
      mark(["name"], line);
      mark([], line);
      return;
    }

    // Headings
    const heading = /^(#{1,})[ \t]+(.*)$/.exec(trimmed);
    if (heading) {
      const level = (heading[1] ?? "").length;
      const title = (heading[2] ?? "").trim();
      table = null;
      if (level === 1) return report(line, "md_second_title");
      if (level > 3) return report(line, "md_heading_deep");
      skipping = false;
      if (level === 2) {
        meal = null;
        day = null;
        const name = word(title);
        if (TARGETS_WORDS.has(name)) section = "targets";
        else if (FOODS_WORDS.has(name)) section = "foods";
        else if (EVERY_DAY.has(name) || WEEKDAYS[name] !== undefined) {
          section = "menu";
          day = EVERY_DAY.has(name) ? { meals: [] } : { weekday: WEEKDAYS[name] as number, meals: [] };
          menu.push(day);
          dayIndex = menu.length - 1;
          mark(["menu", dayIndex], line);
          if (day.weekday !== undefined) mark(["menu", dayIndex, "weekday"], line);
        } else {
          section = "unknown";
          skipping = true;
          report(line, "md_section_unknown");
        }
        return;
      }
      // level 3: a meal of the day
      if (section !== "menu" || day === null) {
        skipping = true;
        return report(line, "md_meal_unknown");
      }
      const mealName = MEAL_WORDS[word(title)];
      if (mealName === undefined) {
        meal = null;
        skipping = true;
        return report(line, "md_meal_unknown");
      }
      meal = { meal: mealName, items: [] };
      day.meals.push(meal);
      mealIndex = day.meals.length - 1;
      mark(["menu", dayIndex, "meals", mealIndex], line);
      return;
    }

    // The content of a section that is not understood is not read, so one mistake is one error and not a cascade
    if (skipping) return;

    // Tables
    if (trimmed.startsWith("|")) {
      if (section !== "targets" && section !== "foods") return report(line, "md_table_unexpected");
      readTableRow(trimmed, line);
      return;
    }

    // Lists
    const item = /^([*+-])(?:[ \t]+(.*))?$/.exec(trimmed);
    if (item) {
      if (rawLine !== rawLine.trimStart()) return report(line, "md_list_nested");
      if (item[2] === undefined || item[2].trim() === "") return report(line, "md_item_empty");
      if (section !== "menu" || day === null || meal === null) return report(line, "md_item_outside_meal");
      const added = readItem(item[2].trim(), line);
      if (added) {
        meal.items.push(added);
        mark(["menu", dayIndex, "meals", mealIndex, "items", meal.items.length - 1], line);
      }
      return;
    }

    // A `key: value`
    const key = /^([A-Za-zÀ-ɏ][A-Za-zÀ-ɏ ]{0,24}):[ \t]*(.*)$/.exec(trimmed);
    if (key) {
      const name = word(key[1] ?? "");
      if (section !== "head") return report(line, "md_key_misplaced");
      if (headKeys.has(name === "notas" ? "notes" : name)) return report(line, "md_key_repeated");
      if (NOTES_WORDS.has(name)) {
        headKeys.add("notes");
        data.notes = (key[2] ?? "").trim();
        mark(["notes"], line);
      } else if (name === "version") {
        headKeys.add("version");
        const version = readImportNumber((key[2] ?? "").trim(), "value");
        if (!version.ok) return report(line, version.code);
        data.version = version.value;
        mark(["version"], line);
      } else report(line, "md_key_unknown");
      return;
    }

    report(line, "md_line_unexpected");
  });

  function readTableRow(row: string, line: number) {
    const body = row.slice(1);
    const cells = splitCells(body.endsWith("|") && !body.endsWith("\\|") ? body.slice(0, -1) : body);
    if (table === null) {
      const kind = section === "targets" ? "targets" : "foods";
      const known = kind === "targets" ? TARGET_COLUMNS : FOOD_COLUMNS;
      const columns = cells.map((cell) => known[word(cell)] ?? null);
      let bad = false;
      columns.forEach((column, i) => {
        if (column === null) {
          report(line, "md_column_unknown");
          bad = true;
        } else if (columns.indexOf(column) !== i) {
          report(line, "md_column_repeated");
          bad = true;
        }
      });
      const required = kind === "targets" ? "day" : "name";
      if (!bad && !columns.includes(required)) {
        report(line, "md_column_missing");
        bad = true;
      }
      // A header that cannot be used makes its rows meaningless: they are skipped instead of reported one by one
      table = { kind, columns: bad ? [] : columns, rows: 0, headerLine: line, separatorSeen: false };
      return;
    }
    const current: Table = table;
    if (!current.separatorSeen) {
      current.separatorSeen = true;
      if (cells.every((cell) => /^:?-{3,}:?$/.test(cell))) return;
    }
    if (current.columns.length === 0) return;
    current.rows += 1;
    if (current.rows > NUTRITION_IMPORT_LIMITS.tableRows) {
      if (current.rows === NUTRITION_IMPORT_LIMITS.tableRows + 1) report(line, "md_table_too_long");
      return;
    }
    if (cells.length !== current.columns.length) return report(line, "md_row_cells");
    if (current.kind === "targets") readTargetRow(cells, current, line);
    else readFoodRow(cells, current, line);
  }

  function readValueCell(cell: string, line: number): number | undefined | null {
    if (cell === "") return undefined;
    const read = readImportNumber(cell, "value");
    if (!read.ok) {
      report(line, read.code);
      return null;
    }
    return read.value;
  }

  function readTargetRow(cells: string[], current: Table, line: number) {
    const row: Record<string, unknown> = {};
    let failed = false;
    current.columns.forEach((column, i) => {
      const cell = cells[i] ?? "";
      if (column === "day") {
        const name = word(cell);
        if (EVERY_DAY.has(name)) return;
        const weekday = WEEKDAYS[name];
        if (weekday === undefined) {
          report(line, "md_day_unknown");
          failed = true;
        } else row.weekday = weekday;
        return;
      }
      const value = readValueCell(cell, line);
      if (value === null) failed = true;
      else if (value !== undefined && column !== null) row[column] = value;
    });
    if (failed) return;
    targets.push(row);
    mark(["targets", targets.length - 1], line);
  }

  function readFoodRow(cells: string[], current: Table, line: number) {
    const row: Record<string, unknown> = {};
    let failed = false;
    current.columns.forEach((column, i) => {
      const cell = cells[i] ?? "";
      if (column === "name") row.name = cell;
      else if (column === "portions") {
        if (cell === "") return;
        const portions: { label: string; grams: number }[] = [];
        for (const part of cell.split(";")) {
          const at = part.lastIndexOf("=");
          const grams = at < 0 ? { ok: false as const, code: "md_portions_format" as const } : readImportNumber(part.slice(at + 1).trim(), "value");
          if (at < 0 || !grams.ok) {
            report(line, "md_portions_format");
            failed = true;
            return;
          }
          portions.push({ label: part.slice(0, at).trim(), grams: grams.value });
        }
        row.portions = portions;
      } else if (column !== null) {
        const value = readValueCell(cell, line);
        if (value === null) failed = true;
        else if (value !== undefined) row[FOOD_VALUE_FIELD[column as ValueKey]] = value;
      }
    });
    if (failed) return;
    foods.push(row);
    mark(["foods", foods.length - 1], line);
  }

  function readItem(body: string, line: number): Record<string, unknown> | null {
    const parts = splitCells(body);
    const item: Record<string, unknown> = {};
    const first = parts[0] ?? "";
    const firstKey = /^([A-Za-zÀ-ɏ]{1,12}):[ \t]*(.*)$/.exec(first);
    if (firstKey && TEXT_WORDS.has(word(firstKey[1] ?? ""))) item.text = (firstKey[2] ?? "").trim();
    else item.food = first;
    if ((item.text ?? item.food) === "") {
      report(line, "md_part_empty");
      return null;
    }
    let ok = true;
    const seen = new Set<string>();
    for (const part of parts.slice(1)) {
      if (part === "") {
        report(line, "md_part_empty");
        ok = false;
        continue;
      }
      const amount = /^(\d[\d.,]*)[ \t]*(g|gr|oz|ml|fl[ \t]*oz|cup|taza)$/i.exec(part);
      const portion = /^(\d[\d.,]*)[ \t]*[x×][ \t]*(.+)$/i.exec(part);
      if (amount || portion) {
        if (seen.has("amount")) {
          report(line, "md_amount_repeated");
          ok = false;
          continue;
        }
        seen.add("amount");
        const number = readImportNumber(amount ? (amount[1] ?? "") : (portion?.[1] ?? ""), "amount");
        if (!number.ok) {
          report(line, number.code);
          ok = false;
          continue;
        }
        item.amount = number.value;
        if (amount) {
          const unit = AMOUNT_UNITS[word(amount[2] ?? "")] ?? "g";
          item.unit = unit;
          // `1 cup` is a cup of liquid and only an item with no food has one. A cup of a food is a portion, written `1 x cup`
          if (unit === "cup_liquid" && item.food !== undefined) {
            report(line, "md_cup_with_food");
            ok = false;
          }
        } else {
          item.unit = "portion";
          item.portion = (portion?.[2] ?? "").trim();
        }
        continue;
      }
      const keyed = /^([A-Za-zÀ-ɏ]{1,14}):[ \t]*(.*)$/.exec(part);
      const name = keyed ? word(keyed[1] ?? "") : "";
      const value = (keyed?.[2] ?? "").trim();
      if (keyed && VALUE_WORDS[name] !== undefined) {
        const field = VALUE_WORDS[name];
        if (seen.has(field)) {
          report(line, "md_key_repeated");
          ok = false;
          continue;
        }
        seen.add(field);
        const number = readImportNumber(value, "value");
        if (!number.ok) {
          report(line, number.code);
          ok = false;
        } else item[field] = number.value;
      } else if (keyed && NOTES_WORDS.has(name)) {
        if (seen.has("notes")) {
          report(line, "md_key_repeated");
          ok = false;
        } else {
          seen.add("notes");
          item.notes = value;
        }
      } else if (keyed && TEXT_WORDS.has(name)) {
        // A line with a food may also carry its own wording, which is the name that shows in the menu
        if (seen.has("text") || item.text !== undefined) {
          report(line, "md_key_repeated");
          ok = false;
        } else {
          seen.add("text");
          item.text = value;
        }
      } else {
        report(line, "md_part_unknown");
        ok = false;
      }
    }
    return ok ? item : null;
  }

  if (!titleSeen && !stopped) report(1, "md_missing_title");
  if (issues.length > 0) return { ok: false, issues, truncated: dropped };

  if (targets.length > 0) data.targets = targets;
  if (foods.length > 0) data.foods = foods;
  if (menu.length > 0) data.menu = menu;
  return { ok: true, data, lines };
}
