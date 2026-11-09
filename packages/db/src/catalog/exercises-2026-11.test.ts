import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { exerciseCategoryEnum, loadRuleEnum, measureEnum } from "../schema";
import {
  aliasesOfExisting,
  alternativeLines,
  combinedLines,
  equipmentIds,
  muscleIds,
  newExercises,
  systemBarNames,
} from "./exercises-2026-11";

// Content checks for the November 2026 catalog (issue 143). No database: the existing public exercises are read from the
// seed of migration 0005, the only one that inserts public exercises. The migration that inserts the new ones must not be
// added to the files read here, or these checks would compare the data with itself.

const root = join(import.meta.dirname, "..", "..", "..", "..");
const seedSql = readFileSync(join(root, "packages", "db", "drizzle", "0005_seed_exercise_library.sql"), "utf8");

type Existing = { slug: string; en: string; es: string };

const existing: Existing[] = [
  ...seedSql.matchAll(
    /\('([a-z0-9-]+)', '\w+', ARRAY\[[^\]]*\], '\w+', (?:NULL|'[^']*'),\s*'([^']*)', '[^']*',\s*'([^']*)', '[^']*'\)/g,
  ),
].map((m) => ({ slug: m[1] ?? "", en: m[2] ?? "", es: m[3] ?? "" }));

/** Same name written with other case, accents, hyphens or spacing counts as the same name. */
const norm = (text: string): string =>
  text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const fixture = JSON.parse(
  readFileSync(join(root, "docs", "examples", "routine-import.example.json"), "utf8"),
) as unknown;

/** Every value of an `exercise` key in the fixture, at any depth. */
function fixtureSlugs(node: unknown, found: string[] = []): string[] {
  if (Array.isArray(node)) node.forEach((item) => fixtureSlugs(item, found));
  else if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (key === "exercise" && typeof value === "string") found.push(value);
      else fixtureSlugs(value, found);
    }
  }
  return found;
}

const existingSlugs = new Set(existing.map((e) => e.slug));
const newSlugs = newExercises.map((e) => e.slug);
const allSlugs = new Set([...existingSlugs, ...newSlugs]);

describe("reading the seed of migration 0005", () => {
  it("finds the 44 public exercises that the library has today", () => {
    expect(existing).toHaveLength(44);
    expect(existing.every((e) => e.en && e.es)).toBe(true);
  });
});

describe("new public exercises", () => {
  it("has a useful size, not a dump", () => {
    expect(newExercises.length).toBeGreaterThanOrEqual(120);
    expect(newExercises.length).toBeLessThanOrEqual(160);
  });

  it("uses clean slugs, unique and different from every existing public slug", () => {
    for (const slug of newSlugs) {
      expect(slug, slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(slug.length, slug).toBeLessThanOrEqual(80);
    }
    expect(new Set(newSlugs).size).toBe(newSlugs.length);
    expect(newSlugs.filter((slug) => existingSlugs.has(slug))).toEqual([]);
  });

  it("uses a category of the enum", () => {
    const valid: readonly string[] = exerciseCategoryEnum.enumValues;
    expect(newExercises.filter((e) => !valid.includes(e.category)).map((e) => e.slug)).toEqual([]);
  });

  it("uses a measure and a load rule of the enums", () => {
    const measures: readonly string[] = measureEnum.enumValues;
    const rules: readonly string[] = loadRuleEnum.enumValues;
    expect(newExercises.filter((e) => !measures.includes(e.measure)).map((e) => e.slug)).toEqual([]);
    expect(newExercises.filter((e) => !rules.includes(e.loadRule)).map((e) => e.slug)).toEqual([]);
  });

  it("uses known equipment and, when there is a default bar, a system bar", () => {
    const equipment: readonly string[] = equipmentIds;
    const bars: readonly string[] = systemBarNames;
    expect(newExercises.filter((e) => !equipment.includes(e.equipment)).map((e) => e.slug)).toEqual([]);
    expect(newExercises.filter((e) => e.bar && !bars.includes(e.bar)).map((e) => e.slug)).toEqual([]);
    // Equipment is stored in at most 80 characters and the identifiers are plain words
    expect(equipmentIds.every((id) => /^[a-z]+(_[a-z]+)*$/.test(id) && id.length <= 80)).toBe(true);
  });

  it("lists muscles as plain identifiers within the table limits", () => {
    for (const e of newExercises) {
      expect(e.muscles.length, e.slug).toBeGreaterThan(0);
      expect(e.muscles.length, e.slug).toBeLessThanOrEqual(10);
      expect(e.muscles.join(",").length, e.slug).toBeLessThanOrEqual(400);
      const allowed: readonly string[] = muscleIds;
      for (const muscle of e.muscles) expect(allowed.includes(muscle), `${e.slug} ${muscle}`).toBe(true);
    }
  });

  it("names every exercise in Spanish and English, trimmed, within the limits", () => {
    for (const e of newExercises) {
      for (const [locale, [name, description]] of [["en", e.en], ["es", e.es]] as const) {
        const where = `${e.slug} ${locale}`;
        expect(name.length, where).toBeGreaterThan(0);
        expect(name, where).toBe(name.trim());
        expect(name.length, where).toBeLessThanOrEqual(120);
        expect(description.length, where).toBeGreaterThan(0);
        expect(description, where).toBe(description.trim());
        expect(description.length, where).toBeLessThanOrEqual(2000);
        expect(name, where).not.toMatch(/\s{2,}/);
        // The style rules of the project: no dashes used as punctuation in the text
        expect(description, where).not.toMatch(/ [-–—] |[–—]/);
        expect(description, where).not.toMatch(/!/);
      }
    }
  });

  it("does not repeat a name among the new ones, in either language", () => {
    for (const locale of ["en", "es"] as const) {
      const names = newExercises.map((e) => norm(e[locale][0]));
      const repeated = names.filter((name, i) => names.indexOf(name) !== i);
      expect(repeated, locale).toEqual([]);
    }
  });

  it("does not reuse the name of an existing exercise in the same language", () => {
    for (const locale of ["en", "es"] as const) {
      const taken = new Set(existing.map((e) => norm(e[locale])));
      expect(newExercises.filter((e) => taken.has(norm(e[locale][0]))).map((e) => e.slug), locale).toEqual([]);
    }
  });
});

describe("aliases of existing exercises", () => {
  it("point to an existing public slug and never collide with a name", () => {
    const names = new Set([
      ...existing.flatMap((e) => [norm(e.en), norm(e.es)]),
      ...newExercises.flatMap((e) => [norm(e.en[0]), norm(e.es[0])]),
    ]);
    for (const [slug, alias] of Object.entries(aliasesOfExisting)) {
      expect(existingSlugs.has(slug), slug).toBe(true);
      for (const text of [...alias.es, ...alias.en]) {
        expect(text, slug).toBe(text.trim());
        expect(text.length, slug).toBeGreaterThan(0);
        expect(names.has(norm(text)), `${slug} ${text}`).toBe(false);
      }
    }
  });
});

describe("combined and alternative example lines", () => {
  it("only name exercises that exist, existing or new", () => {
    for (const entry of [...combinedLines, ...alternativeLines]) {
      expect(entry.slugs.length, entry.line).toBeGreaterThan(0);
      expect(new Set(entry.slugs).size, entry.line).toBe(entry.slugs.length);
      for (const slug of entry.slugs) expect(allSlugs.has(slug), `${entry.line} ${slug}`).toBe(true);
    }
  });

  it("have a unique, trimmed line name and at least two exercises when they are combined", () => {
    const lines = [...combinedLines, ...alternativeLines].map((entry) => entry.line);
    expect(new Set(lines).size).toBe(lines.length);
    expect(lines.every((line) => line === line.trim() && line.length > 0)).toBe(true);
    // A line with a plus sign holds at least two exercises, one with a note may keep a single slug
    for (const entry of combinedLines.filter((c) => c.joinedBy === "plus" && !c.note)) {
      expect(entry.slugs.length, entry.line).toBeGreaterThanOrEqual(2);
    }
    for (const entry of alternativeLines) expect(entry.slugs.length, entry.line).toBeGreaterThanOrEqual(2);
  });

  it("show every way of joining exercises with a generic English line", () => {
    expect(new Set(combinedLines.map((c) => c.joinedBy))).toEqual(new Set(["plus", "comma", "and"]));
    const separator = { plus: " + ", comma: ", ", and: " and " } as const;
    for (const c of combinedLines) expect(c.line, c.line).toContain(separator[c.joinedBy]);
    for (const c of alternativeLines) expect(c.line, c.line).toContain(" or ");
    for (const c of [...combinedLines, ...alternativeLines]) expect(c.line, c.line).toMatch(/^[A-Za-z0-9 ,+-]+$/);
  });
});

describe("routine import example", () => {
  it("only uses public slugs that exist in the library or in the new catalog", () => {
    const used = fixtureSlugs(fixture);
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((slug) => !allSlugs.has(slug))).toEqual([]);
  });
});
