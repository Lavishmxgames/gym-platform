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

  it("keep the unknown facts of the privacy notice out of the texts, they come from one constant in packages/shared", () => {
    const values = (tree: Tree): string[] =>
      Object.values(tree).flatMap((v) => (typeof v === "string" ? [v] : values(v)));
    for (const text of [...values(es), ...values(en)]) {
      for (const marker of ["[CONTACTO", "[RESPONSABLE", "[PROVEEDOR", "[PLAZO"]) expect(text).not.toContain(marker);
    }
    // The values the page fills in
    for (const messages of [es, en]) {
      expect(messages.Privacy.whoController).toContain("{controller}");
      expect(messages.Privacy.whoContact).toContain("{contact}");
      expect(messages.Privacy.share1).toContain("{emailProvider}");
      // The provider tracks the links of the emails it sends, and the notice says who does it (issue 347)
      expect(messages.Privacy.share3).toContain("{emailProvider}");
      // The bot check is a provider too, and it uses the data on its own account as well (issue 45)
      // and every sentence that says the providers act on our behalf names the exception
      for (const text of [messages.Privacy.share1, messages.Privacy.share2, messages.Privacy.share4, messages.Privacy.share5, messages.Privacy.mx6, messages.Privacy.outside4]) expect(text).toContain("Cloudflare");
    }
  });
});
