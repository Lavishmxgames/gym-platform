import { NUTRITION_IMPORT_LIMITS, PROGRAM_IMPORT_MAX_BYTES } from "@gym/shared";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error the config is plain JavaScript without types
import nextConfig from "../next.config.mjs";

// Issue 227: an action that takes the text of a file caps it, and the framework caps the whole request.

const source = fileURLToPath(new URL(".", import.meta.url));
const files = (readdirSync(source, { recursive: true }) as string[])
  .map((name) => name.replaceAll("\\", "/"))
  .filter((name) => /\.tsx?$/.test(name) && !name.includes(".test."));

/** Server code that reads a `file` field of a form */
const readers = files.filter((name) => {
  const text = readFileSync(join(source, name), "utf8");
  return !text.startsWith('"use client"') && /\.get(All)?\(\s*["'`]file["'`]\s*\)/.test(text);
});

describe("files read by server actions", () => {
  it("knows the actions that read one", () => {
    expect(readers.sort()).toEqual(["app/actions/nutrition-import.ts", "app/actions/program-import.ts"]);
  });

  for (const name of readers) {
    it(`${name} caps the length of the text`, () => {
      const text = readFileSync(join(source, name), "utf8");
      expect(text).toMatch(/\bfile(Schema)?\s*[:=]\s*z\.string\(\)(\.\w+\([^()]*\))*\.max\(/);
      expect(text).not.toMatch(/getAll\(\s*["'`]file/);
    });
  }

  // useActionState uploads the previous state with each call, and this one holds a whole preview
  it("does not send the previous preview back with a new file", () => {
    const form = readFileSync(join(source, "components/nutrition/import-form.tsx"), "utf8");
    expect(form).toMatch(/previewNutritionImportAction\(\{\}, data\)/);
  });

  it("caps the request above the largest import and at most at the default of the framework", () => {
    const limit = /^(\d+)kb$/.exec(nextConfig.experimental.serverActions.bodySizeLimit);
    const bytes = Number(limit?.[1]) * 1024;
    const largest = Math.max(PROGRAM_IMPORT_MAX_BYTES, NUTRITION_IMPORT_LIMITS.maxBytes);
    // The file, doubled for the case of all line breaks, and the decisions at 3 bytes a character
    expect(bytes).toBeGreaterThan(2 * largest + 3 * 100_000);
    expect(bytes).toBeLessThanOrEqual(1024 * 1024);
  });
});
