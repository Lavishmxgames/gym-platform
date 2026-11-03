import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string" ? [`${prefix}${key}`] : flatten(value, `${prefix}${key}.`),
  );
}

describe("translation files", () => {
  it("define the same keys in Spanish and English", () => {
    expect(flatten(es).sort()).toEqual(flatten(en).sort());
  });

  it("have no empty values", () => {
    const values = (tree: Tree): string[] =>
      Object.values(tree).flatMap((v) => (typeof v === "string" ? [v] : values(v)));
    for (const text of [...values(es), ...values(en)]) {
      expect(text.trim().length).toBeGreaterThan(0);
    }
  });
});
