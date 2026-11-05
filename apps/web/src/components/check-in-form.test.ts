import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

vi.mock("@/app/actions/check-in", () => ({ saveCheckInAction: async () => ({}) }));

import { CheckInForm } from "./check-in-form";

// Before React hydrates, a native submit of a form without a safe action is a GET: the health answers would
// travel in the address, to history, logs and the Referer. The server rendered markup must not allow it.

const render = (locale: "en" | "es", messages: object, defaults = null as Parameters<typeof CheckInForm>[0]["defaults"]) =>
  renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: createElement(CheckInForm, { defaults, notesMax: 500, shownDay: "2026-11-04", timeZone: "Europe/Madrid", timeZoneFallback: false }),
    }),
  );

describe("check-in form before hydration", () => {
  for (const [locale, messages] of [["en", en], ["es", es]] as const) {
    it(`renders a POST form and a disabled submit button, no GET path (${locale})`, () => {
      const html = render(locale, messages);
      const form = html.match(/<form[^>]*>/)?.[0] ?? "";
      expect(form).toMatch(/method="post"/i);
      expect(form).not.toMatch(/method="get"/i);
      expect(form).not.toMatch(/\saction=/i);
      // The only submit button is disabled, which also blocks the implicit submit of the Enter key
      const submits = html.match(/<button[^>]*type="submit"[^>]*>/g) ?? [];
      expect(submits).toHaveLength(1);
      expect(submits[0]).toMatch(/disabled/);
    });
  }

  it("renders every key it needs in both languages, with a saved entry", () => {
    const defaults = { sleepHours: 7.5, sleepQuality: 4, sessionEffort: 8, notes: "ok", discomforts: [{ zone: "knee" as const, intensity: 8 }] };
    expect(render("en", en, defaults)).toContain("Update check-in");
    expect(render("es", es, defaults)).toContain("Actualizar registro");
  });

  it("names the time zone it uses", () => {
    expect(render("en", en)).toContain("Europe/Madrid");
  });
});

describe("every form of the app", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx$/.test(name)) files.push(path);
    }
  };
  walk(join(import.meta.dirname, ".."));

  it("passes a server action or a method to each form, so a native submit before hydration is never a GET", () => {
    const offenders: string[] = [];
    for (const file of files) {
      for (const match of readFileSync(file, "utf8").matchAll(/<form\b[^>]*>/g)) {
        if (!/\baction=\{/.test(match[0]) && !/\bmethod=/.test(match[0])) offenders.push(`${file}: ${match[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
