import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// The Stone and royal blue palette lives once, in the `@theme` block of globals.css (ADR 0014). This test reads it from there, so a
// palette edit cannot slip past it: every documented text pair must keep 4.5 to 1, large text 3 to 1.

const css = readFileSync(join(import.meta.dirname, "app", "globals.css"), "utf8");
const themeBlock = css.match(/@theme\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
const tokens = Object.fromEntries([...themeBlock.matchAll(/--color-([a-z]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((match) => [match[1]!, match[2]!.toLowerCase()]));

const channel = (hex: string, at: number) => {
  const value = parseInt(hex.slice(at, at + 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string) => 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);

/** WCAG 2.x contrast ratio between two #rrggbb colours */
const contrast = (a: string, b: string): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

type Name = "stone" | "surface" | "ink" | "gray" | "royal" | "navy" | "sky" | "tint" | "danger" | "success" | "paper";
type Pair = { text: Name; on: Name; use: string; large?: true; documented?: number };

// Every text and background pair the design uses. `large` means 24 px, or 19 px bold, or more, or a graphic: 3 to 1
const PAIRS: Pair[] = [
  { text: "ink", on: "stone", use: "main text", documented: 14.44 },
  { text: "gray", on: "stone", use: "support text, cards on stone", documented: 6.97 },
  { text: "royal", on: "stone", use: "links, eyebrows, outline buttons, focus ring", documented: 8.31 },
  { text: "surface", on: "royal", use: "primary buttons, data cards", documented: 9.71 },
  { text: "surface", on: "navy", use: "hero, dark cards, outline buttons", documented: 15.07 },
  { text: "stone", on: "navy", use: "hero lead, eyebrow, prescribed card" },
  { text: "sky", on: "navy", use: "details on dark", documented: 7.06 },
  { text: "ink", on: "sky", use: "badges, accent buttons, marquee strip", documented: 7.9 },
  { text: "royal", on: "tint", use: "light labels", documented: 8.38 },
  { text: "tint", on: "navy", use: "light labels on dark", documented: 13.01 },
  { text: "ink", on: "surface", use: "card titles" },
  { text: "gray", on: "surface", use: "card text" },
  { text: "royal", on: "surface", use: "outline buttons on a card" },
  { text: "stone", on: "ink", use: "footer text" },
  { text: "surface", on: "ink", use: "footer links and name" },
  { text: "tint", on: "royal", use: "line of the access panel over its royal circle" },
  { text: "sky", on: "royal", use: "eyebrow of the access panel if the royal circle ever reaches it" },
  { text: "ink", on: "tint", use: "text of the check-in card on the dashboard" },
  { text: "navy", on: "tint", use: "badge of the check-in card, title of cards on tint" },
  { text: "navy", on: "surface", use: "partial pill on a tint card" },
  { text: "navy", on: "tint", use: "partial pill on a light card" },
  { text: "tint", on: "royal", use: "idle sidebar item on hover" },
  // Messages of the private forms: always with an icon and words, never colour alone
  { text: "danger", on: "stone", use: "error text on the page" },
  { text: "danger", on: "surface", use: "error text on a card, destructive outline button" },
  { text: "danger", on: "tint", use: "error text on a tinted card" },
  { text: "success", on: "stone", use: "saved text on the page" },
  { text: "success", on: "surface", use: "saved text on a card" },
  { text: "surface", on: "danger", use: "destructive outline button on hover" },
  { text: "gray", on: "tint", use: "support text on a tinted card" },
  { text: "ink", on: "stone", use: "text of a correction form on stone" },
  { text: "royal", on: "tint", use: "icon of the safety notice" },
  // Page anatomy of issue 132: chips, week strip and text links
  { text: "navy", on: "stone", use: "pending chip and day of the week on the page" },
  { text: "gray", on: "stone", use: "day of rest and missed day in the week strip" },
  { text: "surface", on: "navy", use: "text link on the primary card, and the workout title" },
  { text: "tint", on: "navy", use: "support text and text link on hover on the primary card" },
  { text: "sky", on: "navy", use: "eyebrow of the primary card" },
  { text: "ink", on: "sky", use: "filled button and chip on the primary card" },
  { text: "royal", on: "stone", use: "text link on the page" },
  { text: "royal", on: "surface", use: "text link on a secondary card" },
  { text: "danger", on: "surface", use: "icon of the error state of a block" },
  // The white page of My account and the panel of the account menu (issue 136): a named token, "paper"
  { text: "ink", on: "paper", use: "text of the account page, name and email in the menu, menu rows" },
  { text: "gray", on: "paper", use: "support text and labels on the account page and in the menu" },
  { text: "royal", on: "paper", use: "links and outline buttons on the account page, focus ring on the white page and in the menu" },
  { text: "navy", on: "paper", use: "section name in the top bar, current language in the menu" },
  { text: "danger", on: "paper", use: "error text, delete button and title of the danger zone on the white page" },
  { text: "success", on: "paper", use: "saved and done messages on the white page" },
  { text: "surface", on: "danger", use: "delete button on hover on the white page" },
  { text: "ink", on: "tint", use: "current row and name of the avatar pill in the account menu and the top bar" },
  { text: "navy", on: "tint", use: "current row of the account menu" },
  { text: "ink", on: "sky", use: "initials of the avatar on the navy top bar" },
  { text: "surface", on: "navy", use: "initials of the avatar on the light top bar, brand and name on the mobile top bar" },
  { text: "surface", on: "royal", use: "avatar button when the account page is the current one, on the mobile top bar" },
  { text: "ink", on: "surface", use: "name of the section in the light top bar" },
  { text: "royal", on: "sky", use: "focus ring on the marquee strip, a control and not text", large: true },
  { text: "sky", on: "royal", use: "decorative only, never text", large: true, documented: 4.55 },
];

describe("the stone and royal blue tokens", () => {
  it("define the eight colours of the palette, the two message colours and the white of the account page in globals.css", () => {
    expect(tokens).toEqual({ stone: "#e5e4dc", surface: "#f6f5f0", ink: "#141414", gray: "#4a4a47", royal: "#0033a0", navy: "#0a1b4d", sky: "#8fa9e8", tint: "#dce5f8", danger: "#991b1b", success: "#166534", paper: "#ffffff" });
  });

  for (const pair of PAIRS) {
    const limit = pair.large ? 3 : 4.5;
    it(`${pair.text} on ${pair.on} keeps ${limit} to 1 (${pair.use})`, () => {
      const ratio = contrast(tokens[pair.text]!, tokens[pair.on]!);
      expect(ratio).toBeGreaterThanOrEqual(limit);
      if (pair.documented) expect(ratio).toBeCloseTo(pair.documented, 1);
    });
  }

  it("never puts light text on sky: surface on sky is about 2.3 to 1", () => {
    expect(contrast(tokens.surface!, tokens.sky!)).toBeLessThan(3);
    expect(PAIRS.filter((pair) => pair.on === "sky" && pair.text !== "ink" && !pair.large)).toEqual([]);
  });

  it("computes known ratios right, so the check itself can be trusted", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    // A pair that must fail as text: sky on royal is only 4.55 and sky on stone is lower than 3
    expect(contrast(tokens.sky!, tokens.stone!)).toBeLessThan(3);
  });
});

describe("the form fields of the access screens", () => {
  it("has a field border (gray) with at least 3 to 1 against the stone page and the surface field, WCAG 1.4.11", () => {
    expect(contrast(tokens.gray!, tokens.stone!)).toBeGreaterThanOrEqual(3);
    expect(contrast(tokens.gray!, tokens.surface!)).toBeGreaterThanOrEqual(3);
  });

  it("draws the fields with that border, 1.5 px, 52 px tall, in both forms", () => {
    for (const file of ["components/auth-form.tsx", "components/forgot-password-form.tsx"]) {
      const source = readFileSync(join(import.meta.dirname, file), "utf8");
      const field = source.match(/const inputClass = "([^"]*)"/)?.[1] ?? "";
      expect(field, file).toContain("border-[1.5px]");
      expect(field, file).toContain("border-gray");
      expect(field, file).toContain("bg-surface");
      expect(field, file).toContain("min-h-13");
      expect(field, file).toContain("text-base");
    }
  });
});

describe("the white of the account page (issue 136)", () => {
  it("is pure white, a named token, and the base of the page is still stone", () => {
    expect(tokens.paper).toBe("#ffffff");
    expect(css).toMatch(/--color-paper:\s*#ffffff/);
    expect(css).toMatch(/background-color:\s*var\(--color-stone\)/);
  });

  it("keeps the border of the cards and the fields visible on it, 3 to 1 for the fields, and the card border is only decoration", () => {
    expect(contrast(tokens.gray!, tokens.paper!)).toBeGreaterThanOrEqual(3);
    // Fields keep the surface fill with a gray border: surface on paper is a soft step, the border is what shows the edge
    expect(contrast(tokens.gray!, tokens.surface!)).toBeGreaterThanOrEqual(3);
  });

  it("keeps the focus ring (royal) visible on white, 3 to 1 for a control", () => {
    expect(contrast(tokens.royal!, tokens.paper!)).toBeGreaterThanOrEqual(3);
    expect(contrast(tokens.surface!, tokens.navy!)).toBeGreaterThanOrEqual(3);
  });
});

describe("the form fields of the private app", () => {
  const field = readFileSync(join(import.meta.dirname, "components/ui/field.tsx"), "utf8");
  const classOf = (name: string) => field.match(new RegExp(`export const ${name} = "([^"]*)"`))?.[1] ?? "";

  it("uses the same look as the access fields: 52 px, 1.5 px gray border, surface background, 16 px text", () => {
    for (const name of ["inputClass", "selectClass", "textareaClass"]) {
      const classes = classOf(name);
      for (const expected of ["min-h-13", "border-[1.5px]", "border-gray", "bg-surface", "text-base", "text-ink", "w-full", "min-w-0"]) expect(classes, `${name} ${expected}`).toContain(expected);
    }
  });

  it("keeps the border at 3 to 1 against stone and surface, and the message colours at 4.5 to 1 against stone, surface and tint", () => {
    expect(contrast(tokens.gray!, tokens.stone!)).toBeGreaterThanOrEqual(3);
    expect(contrast(tokens.gray!, tokens.surface!)).toBeGreaterThanOrEqual(3);
    for (const colour of ["danger", "success"]) for (const on of ["stone", "surface"]) expect(contrast(tokens[colour]!, tokens[on]!), `${colour} on ${on}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens.danger!, tokens.tint!)).toBeGreaterThanOrEqual(4.5);
  });

  it("shows an invalid field with a danger border as well as the words and the icon of the message", () => {
    expect(classOf("inputClass")).toContain("aria-[invalid=true]:border-danger");
  });
});

describe("the type scale of the page anatomy (ADR 0014, issue 132)", () => {
  const themeSizes = Object.fromEntries([...themeBlock.matchAll(/--text-([a-z]+(?:-[a-z]+)*):\s*([0-9.]+)rem\s*;/g)].map((match) => [match[1]!, Number(match[2]) * 16]));
  const lines = Object.fromEntries([...themeBlock.matchAll(/--text-([a-z]+(?:-[a-z]+)*)--line-height:\s*([0-9.]+)rem\s*;/g)].map((match) => [match[1]!, Number(match[2]) * 16]));

  it("is 30/34, 36/40 and 40/44 for the title, 22/28 for a section, 18/24 for a card, 26 for the prescription and 17/22 for a row name", () => {
    const { session, "session-lg": sessionLg, ...page } = themeSizes;
    const { session: sessionLine, "session-lg": sessionLgLine, ...pageLines } = lines;
    expect(page).toEqual({ title: 30, "title-md": 36, "title-lg": 40, section: 22, card: 18, figure: 26, row: 17 });
    expect(pageLines).toEqual({ title: 34, "title-md": 40, "title-lg": 44, section: 28, card: 24, figure: 28, row: 22 });
    expect([session, sessionLine, sessionLg, sessionLgLine]).toEqual([32, 36, 40, 44]);
  });

  it("names the card title of Today (addendum of 2026-12-26): 32/36 on a phone, 40/44 from the 400 px breakpoint, in the workout card only", () => {
    expect(themeBlock).toMatch(/--breakpoint-compact:\s*25rem\s*;/);
    const card = readFileSync(new URL("./components/dashboard/today-card.tsx", import.meta.url), "utf8");
    expect(card).toContain("text-session compact:text-session-lg");
    for (const file of ["components/ui/page-header.tsx", "components/dashboard/todo-list.tsx", "components/dashboard/week-strip.tsx"]) expect(readFileSync(new URL(`./${file}`, import.meta.url), "utf8")).not.toContain("text-session");
  });

  it("never names a font size like a colour: `text-focus` would be read as the colour and the size would silently be 16 px", () => {
    const colors = new Set([...themeBlock.matchAll(/--color-([a-z-]+):/g)].map((match) => match[1]!));
    for (const name of Object.keys(themeSizes)) expect(colors.has(name), `--text-${name} collides with --color-${name}`).toBe(false);
  });

  it("keeps every size at 14 px or more, and keeps the line heights of the headings even", () => {
    for (const size of Object.values(themeSizes)) expect(size).toBeGreaterThanOrEqual(14);
    for (const name of ["title", "title-md", "title-lg", "session", "session-lg", "section", "card"]) expect(lines[name]! % 2).toBe(0);
  });

  it("never uses a text size under 14 px in the new components: no text-xs and no pixel size below 14", () => {
    for (const file of ["components/ui/page.tsx", "components/ui/page-header.tsx", "components/ui/section.tsx", "components/ui/text-link.tsx", "components/ui/status-chip.tsx", "components/ui/block-error.tsx", "components/ui/card.tsx", "components/dashboard/today-card.tsx", "components/dashboard/todo-list.tsx", "components/dashboard/week-strip.tsx", "components/dashboard/key-data.tsx", "components/progress/weight-section.tsx", "components/progress/maxes-section.tsx", "components/progress/summary-cards.tsx", "components/progress/weeks-section.tsx", "components/progress/loads-section.tsx", "components/progress/line-chart.tsx", "components/ui/segmented-control.tsx", "components/ui/back-link.tsx", "components/programs/program-list.tsx", "components/programs/program-view.tsx", "components/programs/program-about.tsx", "components/programs/session-view.tsx", "components/programs/routines-nav.tsx", "components/program-activation.tsx", "components/program-form.tsx", "components/bar-selector.tsx", "components/set-form.tsx", "app/[locale]/app/log/page.tsx", "app/[locale]/app/log/[id]/page.tsx"]) {
      const source = readFileSync(join(import.meta.dirname, file), "utf8");
      expect(source, file).not.toMatch(/\btext-xs\b/);
      for (const size of source.matchAll(/text-\[(\d+)px\]/g)) expect(Number(size[1]), file).toBeGreaterThanOrEqual(14);
    }
  });
});

describe("the base styles", () => {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const motionStart = plain.indexOf("@media (prefers-reduced-motion: no-preference)");

  it("gives every interactive element a focus ring built from the tokens", () => {
    expect(plain).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus-ring\)/);
    expect(plain).toMatch(/--focus-ring:\s*var\(--color-focus\)/);
    expect(plain).toMatch(/\.on-dark\s*\{[^}]*--focus-ring:\s*var\(--color-surface\)/);
  });

  it("keeps all motion inside prefers-reduced-motion: no-preference, and the scroll driven part inside @supports", () => {
    expect(motionStart).toBeGreaterThan(0);
    // Every keyframes block is after the start of the motion block
    for (const match of plain.matchAll(/@keyframes/g)) expect(match.index).toBeGreaterThan(motionStart);
    const motion = plain.slice(motionStart);
    const supports = motion.slice(motion.indexOf("@supports"));
    expect(supports).toContain("(animation-timeline: view())");
    expect(supports).toContain("(animation-range: entry)");
    expect(supports).toContain("@keyframes reveal");
    // The scroll driven rules are not outside the @supports block
    expect(motion.slice(0, motion.indexOf("@supports"))).not.toContain("animation-timeline");
    // The copy only shows with motion
    expect(motion).toMatch(/\.marquee-list\.marquee-copy-clone\s*\{\s*display:\s*flex/);
  });

  it("writes animation-timeline after the animation shorthand, which would reset it", () => {
    const rules = [...plain.matchAll(/\{([^{}]*animation-timeline[^{}]*)\}/g)];
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) {
      const body = rule[1]!;
      expect(body.indexOf("animation:")).toBeGreaterThanOrEqual(0);
      expect(body.indexOf("animation-timeline")).toBeGreaterThan(body.indexOf("animation:"));
    }
  });

  it("animates only translate, scale and opacity", () => {
    const keyframes = [...plain.matchAll(/@keyframes\s+\w+\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)].map((match) => match[1]!);
    expect(keyframes.length).toBeGreaterThan(0);
    for (const body of keyframes) {
      for (const property of body.matchAll(/([a-z-]+)\s*:/g)) expect(["opacity", "translate", "scale"]).toContain(property[1]);
    }
    for (const transition of plain.matchAll(/transition:\s*([^;]+);/g)) expect(transition[1]).toMatch(/^(translate|opacity|scale)\b/);
  });

  it("keeps the marquee static by default: the pause control and the copy are hidden outside the motion block", () => {
    const outside = plain.slice(0, motionStart);
    // The copy needs the same specificity as .marquee-list (which sets display: flex) or the list would win
    expect(outside.indexOf(".marquee-list.marquee-copy-clone")).toBeGreaterThanOrEqual(0);
    expect(outside).toMatch(/\.marquee-pause,\s*\.marquee-list\.marquee-copy-clone\s*\{\s*display:\s*none/);
  });
});

describe("the classes the design components use", () => {
  const alias: Record<string, string> = { primary: "royal", "on-primary": "surface", accent: "sky", "on-accent": "ink", muted: "gray", focus: "royal" };
  const hex = (name: string) => tokens[alias[name] ?? name];
  const files = ["app/[locale]/page.tsx", "components/ui/button.tsx", "components/ui/card.tsx", "components/ui/status-badge.tsx", "components/app-shell.tsx", "components/app-nav.tsx", "components/account-menu.tsx", "components/shell-column.tsx", "components/section-name.tsx", "components/ui/page.tsx", "components/ui/section.tsx", "components/ui/text-link.tsx", "components/ui/status-chip.tsx", "components/ui/block-error.tsx", "components/dashboard/today-card.tsx", "components/dashboard/todo-list.tsx", "components/dashboard/week-strip.tsx", "components/dashboard/key-data.tsx", "components/progress/weight-section.tsx", "components/progress/maxes-section.tsx", "components/progress/summary-cards.tsx", "components/progress/weeks-section.tsx", "components/progress/loads-section.tsx", "components/progress/line-chart.tsx", "app/[locale]/app/progress/page.tsx", "app/[locale]/app/page.tsx", "components/access-layout.tsx", "components/ui/field.tsx", "components/ui/panel.tsx", "components/ui/page-header.tsx", "components/ui/icons.tsx", "components/check-in-form.tsx", "components/ui/scale-field.tsx", "components/check-in-week.tsx", "components/weekly-weight-form.tsx", "components/weight-field.tsx", "components/remove-check-in.tsx", "components/max-forms.tsx", "components/max-correction-form.tsx", "components/max-announcer.tsx", "app/[locale]/app/check-in/page.tsx", "app/[locale]/app/maxes/page.tsx", "components/ui/segmented-control.tsx", "components/ui/back-link.tsx", "components/programs/program-list.tsx", "components/programs/program-view.tsx", "components/programs/program-about.tsx", "components/programs/session-view.tsx", "components/programs/routines-nav.tsx", "components/program-activation.tsx", "components/program-form.tsx", "components/bar-selector.tsx", "components/set-form.tsx", "app/[locale]/app/programs/page.tsx", "app/[locale]/app/programs/[id]/page.tsx", "app/[locale]/app/programs/new/page.tsx", "app/[locale]/app/programs/[id]/sessions/[workoutId]/page.tsx", "app/[locale]/app/log/page.tsx", "app/[locale]/app/log/[id]/page.tsx"];

  it("keeps 4.5 to 1 for every text and background pair that sits in the same class string and state", () => {
    let checked = 0;
    for (const file of files) {
      const source = readFileSync(join(import.meta.dirname, file), "utf8");
      for (const literal of source.matchAll(/"([^"\n]*\b(?:bg|text)-[^"\n]*)"/g)) {
        const groups = new Map<string, { bg?: string; text?: string }>();
        for (const cls of literal[1]!.split(/\s+/)) {
          const match = cls.match(/^((?:[a-z-]+:)*)(bg|text)-([a-z-]+)$/);
          if (!match || !hex(match[3]!)) continue;
          const group = groups.get(match[1]!) ?? {};
          group[match[2] as "bg" | "text"] = match[3]!;
          groups.set(match[1]!, group);
        }
        // A state with only one of the two inherits the other from the base state, so fill it in
        const base = groups.get("") ?? {};
        for (const group of groups.values()) {
          const bg = group.bg ?? base.bg;
          const text = group.text ?? base.text;
          if (!bg || !text) continue;
          checked++;
          expect(contrast(hex(text)!, hex(bg)!), `${file}: ${literal[1]}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
    expect(checked).toBeGreaterThan(10);
  });

  it("puts sky only on decoration that hides on narrow screens and from assistive tech, never under text", () => {
    const source = readFileSync(join(import.meta.dirname, "app/[locale]/page.tsx"), "utf8");
    const decorative = [...source.matchAll(/<div\b[^>]*\bbg-sky\b[^>]*\/>/g)].map((match) => match[0]);
    expect(decorative.length).toBeGreaterThan(0);
    for (const tag of decorative) {
      expect(tag).toContain('aria-hidden="true"');
      expect(tag).toMatch(/max-(lg|xl):hidden/);
    }
  });
});

describe("the set form (issue 200)", () => {
  const source = readFileSync(join(import.meta.dirname, "components/set-form.tsx"), "utf8");

  it("uses the shared form pieces and no legacy neutral, red, green or raw size classes", () => {
    expect(source).not.toMatch(/\b(?:border|text|bg)-(?:neutral|red|green)-\d+/);
    expect(source).not.toMatch(/\btext-xs\b/);
    expect(source).not.toMatch(/style=/);
    for (const piece of ["<Field", "inputClass", "selectClass", "<Button", "<FormMessage"]) expect(source, piece).toContain(piece);
  });

  it("has one submit, filled by default and outlined when nested, and keeps the guarded submit and the status region", () => {
    expect(source.match(/<Button\b/g)).toHaveLength(1);
    expect(source).not.toContain("<button");
    expect(source.match(/variant=/g)).toHaveLength(1);
    // Filled by default, outlined only for a nested form, so a page with several open forms keeps one filled button (issue 215)
    expect(source).toContain('variant={nested ? "secondary" : "primary"}');
    expect(source).toContain("useGuardedSubmit");
    expect(source).toMatch(/aria-live="polite"/);
    expect(source.match(/aria-live=/g)).toHaveLength(1);
    // The compact button of a planned line sits beside the fields, as tall as them. The free form keeps the large one
    expect(source).toContain('size={line ? "md" : "lg"}');
    expect(source).toContain('type="submit"');
    expect(source).toContain("disabled:cursor-not-allowed");
  });
});

describe("the open workout pages (issue 202)", () => {
  const read = (file: string) => readFileSync(join(import.meta.dirname, file), "utf8");
  const pages = ["app/[locale]/app/log/page.tsx", "app/[locale]/app/log/[id]/page.tsx"];

  it("use the tokens: no neutral, red or green classes, no text-xs, no pixel size under 14 and no inline styles", () => {
    for (const file of pages) {
      const source = read(file);
      expect(source, file).not.toMatch(/\b(?:border|text|bg|ring|divide)-(?:neutral|red|green|gray-\d)/);
      expect(source, file).not.toMatch(/\btext-xs\b/);
      expect(source, file).not.toMatch(/style=/);
      for (const size of source.matchAll(/text-\[(\d+)px\]/g)) expect(Number(size[1]), file).toBeGreaterThanOrEqual(14);
    }
  });

  it("build on the shared page, header, button and message pieces, and keep the error region", () => {
    for (const file of pages) {
      const source = read(file);
      // The button of the open workout is the finish control, built on the shared Button
      const button = file === pages[1] ? "<FinishWorkout" : "<Button";
      for (const piece of ["<Page>", "<PageHeader", button, "<FormMessage", "<BackLink"]) expect(source, `${file} ${piece}`).toContain(piece);
      expect(source, file).toContain('role="alert"');
      expect(source, file).not.toMatch(/<main\b/);
    }
  });

  it("has no raw underlined button: the delete controls and the summaries use the shared classes", () => {
    const source = read(pages[1]!);
    expect(source).not.toMatch(/className="[^"]*\bunderline\b/);
    // The three delete controls are the shared confirmation, which uses the shared text button class (a bare submit button never removes a set)
    expect(source.match(/<ConfirmRemove\b/g)).toHaveLength(3);
    expect(source).not.toContain("summaryTextButtonClass");
    expect(read("components/confirm-remove.tsx")).toContain("summaryTextButtonClass");
    expect(source.match(/className=\{summaryLinkClass\}/g)).toHaveLength(1);
    expect(source.match(/className=\{summaryButtonClass\}/g)).toHaveLength(1);
    const link = read("components/ui/text-link.tsx");
    for (const name of ["textButtonClass", "summaryLinkClass", "summaryButtonClass"]) {
      const classes = link.match(new RegExp(`export const ${name} = "([^"]*)"`))?.[1] ?? "";
      for (const expected of name === "summaryButtonClass" ? ["min-h-12", "border-royal", "font-semibold"] : ["min-h-11", "underline", "font-semibold"]) expect(classes, `${name} ${expected}`).toContain(expected);
      expect(classes, name).not.toMatch(/\btext-xs\b/);
      // The base focus-visible ring of globals.css must reach these controls
      expect(classes, name).not.toMatch(/outline-(?:none|hidden)|focus(?:-visible)?:outline|ring-0|focus:ring/);
    }
  });

  it("keeps one filled button: the list has one, the open workout has none of its own (finish is outlined) besides the set form", () => {
    expect(read(pages[0]!).match(/<Button\b/g)).toHaveLength(1);
    expect(read(pages[0]!)).not.toMatch(/variant=/);
    const open = read(pages[1]!);
    expect(open).not.toMatch(/<Button\b/);
    expect(open).not.toMatch(/variant="(?:primary|accent)"/);
    expect(open).not.toContain("<button type=\"submit\" className=\"min-h-11 rounded");
    expect(open).toContain('tone="light"');
    // The finish control is outlined on the page. Its one filled button is the Yes inside the open dialog
    const finish = read("components/workout/finish-workout.tsx");
    expect(finish).toContain('variant={tone === "dark" ? "outline" : "secondary"}');
    // A `Button` with no variant is filled, so each one must say its own
    expect(finish.match(/<Button\b/g)).toHaveLength(3);
    expect(finish.match(/\bvariant=/g)).toHaveLength(3);
    expect(finish.match(/variant="(?:primary|accent)"/g)).toHaveLength(1);
    expect(finish).toMatch(/<Button type="submit" variant="primary"/);
  });

  it("passes nested to every set form but the one of the next set, and to the free one while a planned set is left (issues 215 and 326)", () => {
    const open = read(pages[1]!);
    const forms = open.match(/<SetForm\b[^>]*\/>/g) ?? [];
    expect(forms).toHaveLength(3);
    expect(forms.filter((form) => form.includes("line=")).every((form) => /\bnested\b/.test(form))).toBe(true);
    expect(forms.find((form) => form.includes("nested={item.id !== filledLineId}"))).toBeDefined();
    expect(forms.find((form) => form.includes("nested={!isCurrent || item.id !== filledLineId}"))).toBeDefined();
    expect(forms.find((form) => !form.includes("line="))).toContain("nested={hasCurrentForm}");
  });
});

describe("motion in the app (ADR 0014 addendum of 2026-12-26, issue 160)", () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : /\.tsx$/.test(entry.name) ? [join(dir, entry.name)] : []));
  // A class that moves something: scale, translate or rotate on a pointer or focus state, animate, a duration or a transition of a transform property
  const moves = /(?:^|[\s"'`:])((?:[a-z-]+:)*)(-?(?:scale|translate|rotate)(?:-[xyz])?-[\w./[\]-]+|animate-[\w-]+|duration-[\w-]+|transition-\[[^\]]*(?:scale|translate|transform|opacity)[^\]]*\])/g;
  const allowed = new Set(["components/ui/button.tsx"]);
  const sources = walk(import.meta.dirname).filter((file) => !/\.test\.tsx?$/.test(file)).map((file) => ({ rel: relative(import.meta.dirname, file).replaceAll("\\", "/"), text: readFileSync(file, "utf8") }));

  it("uses a class that moves something only in the shared Button, and always behind motion-safe", () => {
    for (const { rel, text } of sources) {
      // A fixed rotation of an open `details` (group-open:rotate-180) has no transition: it is a state, not a movement
      const real = [...text.matchAll(moves)].filter((match) => !/^-?(?:scale|translate|rotate)/.test(match[2]!) || /(?:hover|active|focus|focus-visible|group-hover|peer-hover):/.test(match[1]!));
      if (real.length === 0) continue;
      expect(allowed.has(rel), `${rel} has a moving class`).toBe(true);
      for (const match of real) {
        if (/^-?(?:scale|translate|rotate)/.test(match[2]!)) expect(match[1], `${rel}: ${match[0]}`).toContain("motion-safe:");
      }
    }
  });

  it("presses the Button with scale 0.97 for 100 ms, and not when it is disabled", () => {
    const button = sources.find((source) => source.rel === "components/ui/button.tsx")!.text;
    expect(button).toContain("motion-safe:active:scale-97");
    expect(button).toContain("motion-safe:disabled:active:scale-100");
    expect(button).toContain("motion-safe:aria-disabled:active:scale-100");
    expect(button).toContain("[transition-duration:150ms,150ms,150ms,100ms]");
    expect(button).toContain("transition-[color,background-color,border-color,scale]");
  });

  it("fills the week bar once with an individual scale from 0 1, 400 ms, from the left, inside the no-preference guard", () => {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");
    const guard = plain.lastIndexOf("@media (prefers-reduced-motion: no-preference)");
    const block = plain.slice(guard);
    expect(block).toMatch(/@keyframes week-fill\s*\{\s*from\s*\{\s*scale:\s*0 1;\s*\}\s*\}/);
    expect(block).toContain("transform-origin: left");
    expect(block).toMatch(/animation:\s*week-fill 400ms cubic-bezier\(0\.23, 1, 0\.32, 1\) both/);
    expect(block).not.toMatch(/animation-iteration-count:\s*infinite|\binfinite\b/);
    // The class is outside the guard nowhere: without motion the bar is just full
    expect(plain.slice(0, guard)).not.toContain(".week-fill");
    const strip = readFileSync(join(import.meta.dirname, "components/dashboard/week-strip.tsx"), "utf8");
    expect(strip).toContain("week-fill");
    expect(strip).not.toMatch(/style=/);
  });
});
