import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import es from "../messages/es.json";

vi.mock("@/app/actions/check-in", () => ({ saveCheckInAction: async () => ({}) }));

import { CheckInForm } from "./components/check-in-form";

// The check-in and the maxes screens in the Stone and royal blue design (issue 84, ADR 0014). This is a scan of the
// source and of the server markup. The pixels were measured in a browser on a temporary preview, see the ADR.

const read = (file: string) => readFileSync(join(import.meta.dirname, file), "utf8");

const checkInFiles = [
  "app/[locale]/app/check-in/page.tsx",
  "components/check-in-form.tsx",
  "components/weekly-weight-form.tsx",
  "components/weight-field.tsx",
  "components/remove-check-in.tsx",
];
const maxesFiles = ["app/[locale]/app/maxes/page.tsx", "components/max-forms.tsx", "components/max-correction-form.tsx", "components/max-announcer.tsx"];
const sharedFiles = ["components/ui/field.tsx", "components/ui/panel.tsx", "components/ui/page-header.tsx", "components/ui/icons.tsx"];
const allFiles = [...checkInFiles, ...maxesFiles, ...sharedFiles];

describe("the two screens and what they render", () => {
  for (const file of allFiles) {
    const source = read(file);

    it(`${file}: no 12 px text, no style attribute, no black button and no plain gray box`, () => {
      expect(source).not.toMatch(/\btext-xs\b/);
      expect(source).not.toMatch(/\bstyle=/);
      expect(source).not.toContain("bg-neutral-900");
      expect(source).not.toMatch(/\b(?:border|text|bg)-neutral-\d+/);
      // The message colours are tokens now, not the raw palette classes
      expect(source).not.toMatch(/\btext-(?:red|green)-\d+\b/);
    });

    it(`${file}: nothing is truncated and no select or field has a small fixed width`, () => {
      expect(source).not.toMatch(/\btruncate\b|\btext-ellipsis\b|\bline-clamp-\d|\bwhitespace-nowrap\b|\boverflow-hidden\b/);
      // A fixed small width (w-16, w-24, w-[80px]) would cut the text of a select; min-w-0 and max-w-xs (a limit, not a size) are fine
      expect(source).not.toMatch(/(?<![\w-])w-(?:\d{1,2}|\[\d+px\])(?![\w/])/);
    });

    it(`${file}: no raw gray border box, cards come from the Panel classes`, () => {
      expect(source).not.toMatch(/\brounded border\b|\brounded border-/);
    });
  }

  it("uses the shared Button, not a hand made one, in both screens", () => {
    for (const file of [...checkInFiles, ...maxesFiles]) {
      const source = read(file);
      // Every real <button> comes from Button; the only raw one allowed would carry the same min height, and there is none
      expect(source, file).not.toMatch(/<button\b/);
    }
  });

  it("gives each page the shared PageHeader and no other h1", () => {
    for (const file of ["app/[locale]/app/check-in/page.tsx", "app/[locale]/app/maxes/page.tsx"]) {
      const source = read(file);
      expect(source, file).toContain("<PageHeader");
      expect(source, file).not.toMatch(/<h1\b/);
    }
  });

});

describe("the texts of the page header", () => {
  it("exist in both languages for both screens", () => {
    for (const messages of [es, en]) {
      expect(messages.Maxes.eyebrow).toBeTruthy();
      expect(messages.CheckIn.title).toBeTruthy();
      expect(messages.CheckIn.intro).toBeTruthy();
      expect(messages.Maxes.title).toBeTruthy();
      expect(messages.Maxes.intro).toBeTruthy();
    }
  });
});

describe("the check-in form markup", () => {
  const render = (locale: "en" | "es", messages: object, props: Partial<Parameters<typeof CheckInForm>[0]> = {}) =>
    renderToString(
      createElement(NextIntlClientProvider, {
        locale,
        messages,
        timeZone: "UTC",
        onError: (error: Error) => {
          throw error;
        },
        children: createElement(CheckInForm, { defaults: null, notesMax: 500, checkedOn: "2026-11-04", dayLabel: "Wednesday", isToday: true, timeZone: "UTC", timeZoneFallback: false, ...props }),
      }),
    );

  for (const [locale, messages] of [["en", en], ["es", es]] as const) {
    it(`gives every field a label with for, an id, a 52 px height and 16 px text, and every radio a 44 px target (${locale})`, () => {
      const html = render(locale, messages);
      const controls = html.match(/<(input|select|textarea)\b[^>]*>/g)?.filter((tag) => !/type="hidden"/.test(tag)) ?? [];
      // Hours and notes, then the radios of sleep quality (6), effort (11), stomach (6) and 11 zones of 11 options
      expect(controls.filter((tag) => /type="radio"/.test(tag))).toHaveLength(6 + 11 + 6 + 11 * 11);
      expect(controls).toHaveLength(2 + 6 + 11 + 6 + 11 * 11);
      for (const tag of controls) {
        const radio = /type="radio"/.test(tag);
        const id = tag.match(/\sid="([^"]+)"/)?.[1];
        expect(id, tag).toBeTruthy();
        expect(html, tag).toContain(`<label for="${id}"`);
        expect(tag, tag).toContain(radio ? "min-h-11" : "min-h-13");
        expect(tag, tag).toContain("text-base");
        expect(tag, tag).toMatch(radio ? /size-full/ : /w-full/);
      }
    });

    it(`keeps the ids that the focus after a failed save and the tests use (${locale})`, () => {
      const html = render(locale, messages);
      for (const id of ["sleepHours", "sleepQuality", "sessionEffort", "digestiveTolerance", "discomfort_neck", "notes"]) expect(html).toContain(`id="${id}"`);
      expect(html).toContain('id="checkedOn-heading"');
      // The scales are fieldsets with the id the focus goes to, and a tabindex so a script can focus them
      expect(html).toMatch(/<fieldset id="sessionEffort"[^>]*tabindex="-1"[^>]*aria-describedby="effort-help"/);
      expect(html).toMatch(/<textarea id="notes"[^>]*aria-describedby="notes-help"/);
      expect(html).toContain('id="effort-help"');
      expect(html).toContain('id="discomfort-help"');
    });
  }

  it("lays the main answers out in one column on narrow screens and two from 768 px, the zones in two and then three columns", () => {
    const html = render("en", en);
    expect(html).toContain("grid-cols-1");
    expect(html).toContain("md:grid-cols-2");
    // One column below 360 px, so the select text of a zone is never cut on a 320 px phone
    expect(html).toMatch(/class="grid grid-cols-1 gap-4 min-\[360px\]:grid-cols-2 lg:grid-cols-3"/);
  });

  it("writes every help text at 14 px (text-sm) and every control at 16 px (text-base), read from the rendered markup", () => {
    const html = render("en", en);
    for (const id of ["effort-help", "digestive-help", "discomfort-help", "notes-help"]) {
      const tag = html.match(new RegExp(`<p id="${id}"[^>]*>`))?.[0] ?? "";
      expect(tag, id).toContain("text-sm");
      expect(tag, id).not.toContain("text-xs");
    }
    for (const tag of html.match(/<(input|select|textarea)\b[^>]*>/g) ?? []) if (!/type="hidden"/.test(tag)) expect(tag).toContain("text-base");
    for (const tag of html.match(/<(?:legend|label)\b[^>]*>/g) ?? []) expect(tag).not.toMatch(/\btext-xs\b/);
  });

  it("uses a primary shared Button as the only submit", () => {
    const html = render("en", en);
    const submits = html.match(/<button[^>]*type="submit"[^>]*>/g) ?? [];
    expect(submits).toHaveLength(1);
    expect(submits[0]).toContain("bg-primary");
    expect(submits[0]).not.toContain("neutral");
  });

  it("shows the field problems with an icon and words, linked to the field", () => {
    // The form shows an error only after a failed save, which needs the client. The Field itself is tested in ui.test.ts,
    // here we check that the form passes every error through it
    const source = read("components/check-in-form.tsx");
    for (const name of ["sleepHours", "sleepQuality", "sessionEffort", "digestiveTolerance", "notes"]) expect(source).toContain(`error={errorOf("${name}")}`);
  });
});
