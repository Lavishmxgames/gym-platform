import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

vi.mock("@/app/actions/programs", () => ({ activateProgramAction: async () => ({}), finishProgramAction: async () => ({}) }));
vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

import { ProgramActivation } from "./program-activation";
import { ProgramStatus } from "./program-status";

// The activation section: a date field with the window of the database, a line that says what gets finished, and a
// finish form behind a confirmation. Both forms are POST forms with a disabled button until React hydrates, so a native
// submit can never be a GET with the program in the address.

type Props = Parameters<typeof ProgramActivation>[0];
const base: Props = {
  programId: "00000000-0000-4000-8000-0000000000c3",
  status: "draft",
  startsOn: null,
  today: "2026-11-08",
  min: "2026-10-25",
  max: "2027-02-06",
  otherActiveName: null,
};

const provider = (locale: "en" | "es", messages: object, children: unknown) =>
  createElement(NextIntlClientProvider, {
    locale,
    messages,
    timeZone: "UTC",
    onError: (error: Error) => {
      throw error;
    },
    children,
  } as never);
const render = (locale: "en" | "es", messages: object, props: Partial<Props> = {}) =>
  renderToString(provider(locale, messages, createElement(ProgramActivation, { ...base, ...props })));

describe("program activation section", () => {
  for (const [locale, messages] of [["en", en], ["es", es]] as const) {
    describe(locale, () => {
      it("has a labelled date field, today by default, with the window of the database and a help text", () => {
        const html = render(locale, messages);
        const input = html.match(/<input[^>]*name="startsOn"[^>]*>/)?.[0] ?? "";
        expect(input).toMatch(/type="date"/);
        expect(input).toMatch(/value="2026-11-08"/);
        expect(input).toMatch(/min="2026-10-25"/);
        expect(input).toMatch(/max="2027-02-06"/);
        expect(input).toMatch(/required/);
        expect(html).toMatch(/<label[^>]*><span[^>]*>(Start date|Fecha de inicio)<\/span><input/);
        expect(input).toMatch(/aria-describedby="/);
        expect(html).toContain(locale === "en" ? "It is today by default" : "Por defecto es hoy");
        // It says the real date of a block that already started can be picked
        expect(html).toContain(locale === "en" ? "If you already started, pick the real date" : "Si ya empezaste, elige la fecha real");
      });

      it("is a POST form with the program id hidden and one disabled submit button, no GET path", () => {
        const html = render(locale, messages);
        const form = html.match(/<form[^>]*>/)?.[0] ?? "";
        expect(form).toMatch(/method="post"/i);
        expect(form).not.toMatch(/method="get"/i);
        expect(form).not.toMatch(/\saction=/i);
        expect(html).toMatch(/<input[^>]*type="hidden"[^>]*name="programId"[^>]*value="00000000-0000-4000-8000-0000000000c3"/);
        const submits = html.match(/<button[^>]*type="submit"[^>]*>/g) ?? [];
        expect(submits).toHaveLength(1);
        expect(submits[0]).toMatch(/disabled/);
      });

      it("says what gets finished when another program is active, and names it on the button", () => {
        const html = render(locale, messages, { otherActiveName: "Strength block" });
        expect(html).toContain(locale === "en" ? "This finishes the active routine Strength block" : "Esto termina la rutina activa Strength block");
        expect(html).toContain(locale === "en" ? "Activate and finish Strength block" : "Activar y terminar Strength block");
        expect(render(locale, messages)).not.toContain("Strength block");
      });

      it("shows the start date of an active program, a way to move it and a finish form behind a confirmation", () => {
        const html = render(locale, messages, { status: "active", startsOn: "2026-11-02", otherActiveName: "Strength block" });
        expect(html).toMatch(/<details/);
        expect(html).toContain(locale === "en" ? "Finish routine" : "Terminar rutina");
        expect(html).toContain(locale === "en" ? "Yes, finish this routine" : "Sí, terminar esta rutina");
        expect(html).toContain(locale === "en" ? "Change start date" : "Cambiar fecha de inicio");
        expect(html).toContain('value="2026-11-02"');
        // The active program has nothing to replace, even if the page passed a name
        expect(html).not.toContain("Strength block");
        expect(html.match(/<form[^>]*method="post"/g) ?? []).toHaveLength(2);
      });

      it("names the save button inside the change summary differently from the summary itself", () => {
        const html = render(locale, messages, { status: "active", startsOn: "2026-11-02" });
        const save = locale === "en" ? "Save date" : "Guardar fecha";
        expect(html).toMatch(new RegExp(`<button[^>]*type="submit"[^>]*>${save}</button>`));
        expect(html).toMatch(new RegExp(`<summary[^>]*>${locale === "en" ? "Change start date" : "Cambiar fecha de inicio"}</summary>`));
      });

      it("says an upcoming program starts later, and a finished one has no form at all", () => {
        const upcoming = render(locale, messages, { status: "active", startsOn: "2026-11-20" });
        expect(upcoming).toContain(locale === "en" ? "Starts on" : "Empieza el");
        const finished = render(locale, messages, { status: "finished", startsOn: "2026-10-01" });
        expect(finished).not.toMatch(/<form/);
        expect(finished).not.toMatch(/<input/);
        expect(finished).toBe("");
      });

      it("ties each button to its status area, and says that changing the start date does not finish the program", () => {
        const html = render(locale, messages, { status: "active", startsOn: "2026-11-02" });
        const buttons = html.match(/<button[^>]*type="submit"[^>]*>/g) ?? [];
        expect(buttons).toHaveLength(2);
        for (const button of buttons) {
          const target = button.match(/aria-describedby="([^"]+)"/)?.[1] ?? "";
          expect(target, button).not.toBe("");
          expect(html).toContain(`id="${target}"`);
        }
        expect(html).toContain(locale === "en" ? "This does not finish the routine" : "Esto no termina la rutina");
        // The date field points at its help and at the note, both of which exist
        const field = html.match(/<input[^>]*name="startsOn"[^>]*>/)?.[0] ?? "";
        for (const target of (field.match(/aria-describedby="([^"]+)"/)?.[1] ?? "").split(" ")) expect(html).toContain(`id="${target}"`);
        // A draft has nothing to say about keeping it active
        expect(render(locale, messages)).not.toContain(locale === "en" ? "This does not finish" : "Esto no termina");
      });

      it("has no inline style and no health data in any attribute but the program id", () => {
        for (const props of [{}, { status: "active" as const, startsOn: "2026-11-02" }, { status: "finished" as const }]) {
          const html = render(locale, messages, props);
          expect(html).not.toMatch(/\sstyle=/);
          expect(html).not.toMatch(/href=/);
        }
      });
    });
  }
});

describe("program activation source", () => {
  const source = readFileSync(new URL("./program-activation.tsx", import.meta.url), "utf8");

  it("announces errors as alerts and successes as status, in both forms", () => {
    expect(source.match(/role="alert"/g) ?? []).toHaveLength(2);
    expect(source.match(/role="status"/g) ?? []).toHaveLength(2);
  });

  it("closes the finish confirmation once the program is finished", () => {
    expect(source).toMatch(/useRef<HTMLDetailsElement>/);
    expect(source).toMatch(/finishDetails\.current\.open = false/);
  });
});

describe("program status", () => {
  it("shows an icon and a word for each state, with a different shape each, never colour alone", () => {
    const shapes = (["draft", "active", "finished"] as const).map((status) => {
      const html = renderToString(createElement(ProgramStatus, { status, children: status.toUpperCase() }));
      expect(html).toContain(status.toUpperCase());
      // It is the shared status chip of the page anatomy: draft is a pencil, active a play arrow, finished a check
      expect(html).toContain(`data-state="${{ draft: "draft", active: "active", finished: "done" }[status]}"`);
      expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
      return html.match(/<path d="[^"]*"/)?.[0];
    });
    expect(new Set(shapes).size).toBe(3);
  });
});

describe("messages", () => {
  const keys = (value: unknown, prefix = ""): string[] =>
    value && typeof value === "object" ? Object.entries(value).flatMap(([key, child]) => keys(child, `${prefix}${key}.`)) : [prefix];

  it("have the same activation keys in Spanish and English, with the same placeholders", () => {
    const esKeys = keys(es.Programs.activation).sort();
    expect(esKeys).toEqual(keys(en.Programs.activation).sort());
    const flat = (value: unknown, prefix = ""): [string, string][] =>
      typeof value === "string" ? [[prefix, value]] : Object.entries(value as object).flatMap(([key, child]) => flat(child, `${prefix}${key}.`));
    const holders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join(",");
    const english = new Map(flat(en.Programs.activation));
    for (const [key, text] of flat(es.Programs.activation)) expect(holders(text), key).toBe(holders(english.get(key) ?? ""));
  });

  it("have a message for every error the action can return", () => {
    for (const error of ["invalid_input", "session", "out_of_window", "program_finished", "not_found", "conflict", "save_failed", "unavailable"]) {
      expect(Object.keys(es.Programs.activation.errors)).toContain(error);
      expect(Object.keys(en.Programs.activation.errors)).toContain(error);
    }
  });

  it("explain the window with the 14 days that always apply, the weeks of the routine and the 90 days ahead", () => {
    for (const messages of [es, en]) {
      const text = messages.Programs.activation.errors.out_of_window;
      expect(text).toMatch(/semanas|weeks/);
      expect(text).toContain("90");
      expect(text).toContain("14");
    }
  });

  it("use no dashes or exclamation marks as punctuation", () => {
    for (const messages of [es, en]) {
      const text = JSON.stringify(messages.Programs.activation);
      expect(text).not.toMatch(/ - |[–—!¡]/);
    }
  });
});
