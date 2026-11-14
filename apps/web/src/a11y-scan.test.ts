import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// A static scan of the .tsx files for structural accessibility mistakes that do not depend on the design, see
// docs/accessibility.md. It reads the source, it does not run a browser: a person still has to check by hand.

const root = import.meta.dirname;
const files: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.tsx$/.test(name)) files.push(path);
  }
};
walk(root);

type Tag = { text: string; index: number };

/** Every opening tag with that name, including multi line tags and `=>` or `>` inside attribute values */
function tagsOf(source: string, name: string): Tag[] {
  const found: Tag[] = [];
  const start = new RegExp(`<${name}(?=[\\s/>])`, "g");
  for (const match of source.matchAll(start)) {
    let depth = 0;
    let quote = "";
    let end = match.index;
    for (let i = match.index; i < source.length; i++) {
      const char = source[i];
      if (quote) {
        if (char === quote) quote = "";
      } else if (char === '"' || char === "'" || (char === "`" && depth > 0)) quote = char;
      else if (char === "{") depth++;
      else if (char === "}") depth--;
      else if (char === ">" && depth === 0 && source[i - 1] !== "=") {
        end = i;
        break;
      }
    }
    found.push({ text: source.slice(match.index, end + 1), index: match.index });
  }
  return found;
}

/** The string constants of the file, so `className={field}` can be read as the classes it stands for */
function constants(source: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const match of source.matchAll(/const (\w+) = "([^"]*)"/g)) map.set(match[1]!, match[2]!);
  return map;
}

/** The classes the shared form pieces export (inputClass and so on), so a field that uses them is read like one with its own classes */
const sharedConsts = constants(readFileSync(join(root, "components", "ui", "field.tsx"), "utf8"));
// The exported classes of the text controls and the quiet row (issue 202), only the ones whose name ends in Class so a local `base` is never mixed in
for (const file of ["text-link.tsx", "card.tsx"]) {
  for (const [name, value] of constants(readFileSync(join(root, "components", "ui", file), "utf8"))) if (name.endsWith("Class")) sharedConsts.set(name, value);
}
const withShared = (source: string) => new Map([...sharedConsts, ...constants(source)]);

/**
 * True when the position is inside a `Field` of components/ui/field.tsx, which renders the label with htmlFor and wires aria-describedby
 * (tested in ui.test.ts). A self closing `<Field ... />` opens nothing, so it is not counted.
 */
const insideField = (source: string, position: number) => {
  const opened = tagsOf(source, "Field").filter((tag) => tag.index < position && !/\/>$/.test(tag.text)).length;
  const closed = source.slice(0, position).match(/<\/Field>/g)?.length ?? 0;
  return opened > closed;
};

/**
 * A control that takes its id and aria-describedby from the Field: it spreads `{...control}`, sits inside a Field, and does not write its
 * own id or aria-describedby after the spread (that would override the wiring). Such a control is checked like any other instead.
 */
const wiredByField = (source: string, tag: Tag) =>
  /\{\.\.\.control\}/.test(tag.text) && insideField(source, tag.index) && !attr(tag.text, "id") && !attr(tag.text, "aria-describedby");

function classesOf(tag: string, consts: Map<string, string>): string {
  const literal = tag.match(/className="([^"]*)"/)?.[1];
  if (literal !== undefined) return literal;
  const expression = tag.match(/className=\{([\s\S]*?)\}(?=\s|>|\/)/)?.[1] ?? "";
  return expression.replace(/\$\{(\w+)\}|\b(\w+)\b/g, (whole, a: string | undefined, b: string | undefined) => consts.get(a ?? b ?? "") ?? whole);
}

const MIN_HEIGHT = /\bmin-h-(1[1-9]|[2-9]\d)\b|\bh-(1[1-9]|[2-9]\d)\b/;
const attr = (tag: string, name: string) => new RegExp(`\\s${name}(=|\\s|/|>)`).test(tag);
const where = (file: string, tag: Tag) => `${file.slice(root.length + 1)}: ${tag.text.replace(/\s+/g, " ").slice(0, 110)}`;

describe("accessibility scan of the screens", () => {
  it("gives every visible input, select and textarea a label", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const name of ["input", "select", "textarea"]) {
        for (const tag of tagsOf(source, name)) {
          if (/type="hidden"/.test(tag.text)) continue;
          const before = source.slice(0, tag.index);
          const insideLabel = (before.match(/<label\b/g)?.length ?? 0) > (before.match(/<\/label>/g)?.length ?? 0) || wiredByField(source, tag);
          // The id is a string or a template, and the label points at it with the same text
          const id = tag.text.match(/\sid=("[^"]+"|\{`[^`]+`\})/)?.[1];
          const labelled = id !== undefined && source.includes(`htmlFor=${id}`);
          if (!insideLabel && !labelled && !attr(tag.text, "aria-label") && !attr(tag.text, "aria-labelledby")) offenders.push(where(file, tag));
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("sets an autocomplete value on every text, email, password, number, date and textarea field", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const name of ["input", "textarea"]) {
        for (const tag of tagsOf(source, name)) {
          if (/type="hidden"/.test(tag.text)) continue;
          if (!attr(tag.text, "autoComplete")) offenders.push(where(file, tag));
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps real autocomplete values on identity fields, never off", () => {
    const offenders: string[] = [];
    for (const file of files) {
      for (const tag of tagsOf(readFileSync(file, "utf8"), "input")) {
        const value = tag.text.match(/autoComplete=("[^"]*"|\{[^}]*\})/)?.[1] ?? "";
        if (/type="password"/.test(tag.text) && !/current-password|new-password/.test(value)) offenders.push(where(file, tag));
        if (/type="email"/.test(tag.text) && !/"(email|username)"/.test(value)) offenders.push(where(file, tag));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("opens a numeric keyboard on every number field", () => {
    const offenders: string[] = [];
    for (const file of files) {
      for (const tag of tagsOf(readFileSync(file, "utf8"), "input")) {
        if (/type="number"/.test(tag.text) && !/inputMode="(decimal|numeric)"/.test(tag.text)) offenders.push(where(file, tag));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps fields at 16 px or more, so iOS does not zoom on focus, and at least 44 px tall", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const consts = withShared(source);
      for (const name of ["input", "select", "textarea"]) {
        for (const tag of tagsOf(source, name)) {
          if (/type="hidden"/.test(tag.text)) continue;
          // A visually hidden radio is not the target: its label is the 44 px button (bar-selector.test.ts measures the label)
          if (/type="radio"/.test(tag.text) && /className="sr-only"/.test(tag.text)) continue;
          const classes = classesOf(tag.text, consts);
          if (!MIN_HEIGHT.test(classes) || !/\btext-base\b/.test(classes)) offenders.push(where(file, tag));
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("gives every button, link and summary a touch target of at least 44 px", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const consts = withShared(source);
      for (const name of ["button", "Link", "summary"]) {
        for (const tag of tagsOf(source, name)) {
          if (!MIN_HEIGHT.test(classesOf(tag.text, consts))) offenders.push(where(file, tag));
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("wires the status message to the text fields of forms that report errors", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      if (!/useActionState/.test(source)) continue;
      for (const name of ["input", "textarea"]) {
        for (const tag of tagsOf(source, name)) {
          if (/type="hidden"|type="date"/.test(tag.text)) continue;
          if (!attr(tag.text, "aria-describedby") && !wiredByField(source, tag)) offenders.push(where(file, tag));
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("has no image without a text alternative", () => {
    const offenders: string[] = [];
    for (const file of files) {
      for (const tag of tagsOf(readFileSync(file, "utf8"), "img")) if (!attr(tag.text, "alt")) offenders.push(where(file, tag));
    }
    expect(offenders).toEqual([]);
  });

  it("never removes the focus outline in a class or in the CSS", () => {
    const offenders: string[] = [];
    for (const file of files) {
      if (/\boutline-(none|0)\b|focus(-visible)?:outline-(none|0)/.test(readFileSync(file, "utf8"))) offenders.push(file.slice(root.length + 1));
    }
    const css = readFileSync(join(root, "app", "globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    // The only allowed reset is the skip link target, which is a container and not a control
    const resets = [...css.matchAll(/([^{}]+)\{[^}]*outline:\s*(none|0)[^}]*\}/g)].map((match) => match[1]!.trim());
    expect(offenders).toEqual([]);
    expect(resets).toEqual(["main:focus"]);
  });

  it("puts the skip link target on the main landmark of every page", () => {
    const offenders: string[] = [];
    for (const file of files.filter((candidate) => /(page|error|not-found|loading|global-error)\.tsx$/.test(candidate))) {
      for (const tag of tagsOf(readFileSync(file, "utf8"), "main")) if (!/id="main-content"/.test(tag.text)) offenders.push(where(file, tag));
    }
    expect(offenders).toEqual([]);
    const layout = readFileSync(join(root, "app", "[locale]", "layout.tsx"), "utf8");
    expect(layout).toContain('href="#main-content"');
    expect(layout).toContain("<html lang={locale}");
  });

  it("lets zoom happen: the viewport never blocks it", () => {
    const layout = readFileSync(join(root, "app", "[locale]", "layout.tsx"), "utf8");
    expect(layout).not.toMatch(/maximumScale|userScalable/);
  });

  it("gives the data tables header cells with a scope", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      if (/<table\b/.test(source)) expect(source, file).toMatch(/<th scope="(col|row)"/);
    }
  });
});

describe("the scan itself", () => {
  it("does not count a self closing Field as an open one", () => {
    const source = '<Field label="a" /> <input id="x" />';
    expect(insideField(source, source.indexOf("<input"))).toBe(false);
    const open = '<Field label="a">{(control) => <input {...control} />}</Field>';
    expect(insideField(open, open.indexOf("<input"))).toBe(true);
    expect(insideField(open, open.length)).toBe(false);
  });

  it("only trusts the spread of control inside a Field, and not when the control writes its own id or aria-describedby", () => {
    const inside = '<Field label="a">{(control) => <input {...control} name="n" />}</Field>';
    const tag = (source: string) => tagsOf(source, "input")[0]!;
    expect(wiredByField(inside, tag(inside))).toBe(true);
    const outside = '<input {...control} name="n" />';
    expect(wiredByField(outside, tag(outside))).toBe(false);
    const ownId = '<Field label="a">{(control) => <input {...control} id="mine" />}</Field>';
    expect(wiredByField(ownId, tag(ownId))).toBe(false);
    const ownDescribed = '<Field label="a">{(control) => <input {...control} aria-describedby="other" />}</Field>';
    expect(wiredByField(ownDescribed, tag(ownDescribed))).toBe(false);
  });

  it("reads a tag with an arrow function and a greater than sign inside", () => {
    const tag = tagsOf('<select onChange={(event) => go(a > b)} className="x">', "select")[0];
    expect(tag?.text).toBe('<select onChange={(event) => go(a > b)} className="x">');
  });
});
