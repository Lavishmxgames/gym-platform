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
      children: createElement(CheckInForm, { defaults, notesMax: 500, checkedOn: "2026-11-04", dayLabel: "Wednesday, 4 November 2026", isToday: true, timeZone: "Europe/Madrid", timeZoneFallback: false }),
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
    const defaults = { sleepHours: 7.5, sleepQuality: 4, sessionEffort: 8, digestiveTolerance: 2, notes: "ok", discomforts: [{ zone: "knee" as const, intensity: 8 }] };
    expect(render("en", en, defaults)).toContain("Update check-in");
    expect(render("es", es, defaults)).toContain("Actualizar registro");
  });

  it("has a digestive tolerance group with a legend and the five answers as radios, in both languages (issues 82 and 166)", () => {
    for (const [locale, messages, label, first, last] of [
      ["en", en, "How your stomach felt", "Very uncomfortable", "Very comfortable"],
      ["es", es, "Cómo se sintió tu estómago", "Muy incómodo", "Muy cómodo"],
    ] as const) {
      const html = render(locale, messages);
      const group = html.match(/<fieldset[^>]*id="digestiveTolerance"[\s\S]*?<\/fieldset>/)?.[0] ?? "";
      expect(group).toMatch(/aria-describedby="digestive-help"/);
      expect(group).toMatch(/<legend[^>]*>[^<]*/);
      expect(group).toContain(label);
      expect(group).toContain(first);
      expect(group).toContain(last);
      // Six radios, the explicit no answer first, all with the one name the action reads
      expect(group.match(/<input\b[^>]*type="radio"[^>]*>/g)).toHaveLength(6);
      expect(group.match(/name="digestiveTolerance"/g)).toHaveLength(6);
      expect([...group.matchAll(/value="(\d?)"/g)].map((match) => match[1])).toEqual(["", "1", "2", "3", "4", "5"]);
      expect(html).toMatch(/id="digestive-help"/);
    }
  });

  it("checks the saved digestive tolerance when the day already has a check-in, and the no answer option when it has none", () => {
    const defaults = { sleepHours: null, sleepQuality: null, sessionEffort: null, digestiveTolerance: 2, notes: null, discomforts: [] };
    const checked = (html: string) => [...(html.match(/<fieldset[^>]*id="digestiveTolerance"[\s\S]*?<\/fieldset>/)?.[0] ?? "").matchAll(/<input\b[^>]*checked=""[^>]*>/g)].map((match) => match[0].match(/value="(\d?)"/)?.[1]);
    expect(checked(render("en", en, defaults))).toEqual(["2"]);
    expect(checked(render("en", en))).toEqual([""]);
  });

  it("sends the chosen day in a hidden field, and the title says which day when it is not today", () => {
    const html = render("en", en);
    expect(html).toMatch(/<input type="hidden" name="checkedOn" value="2026-11-04"\/>/);
    expect(html).toContain("How was today");
    const past = renderToString(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        timeZone: "UTC",
        children: createElement(CheckInForm, { defaults: null, notesMax: 500, checkedOn: "2026-11-02", dayLabel: "Monday, 2 November 2026", isToday: false, timeZone: "UTC", timeZoneFallback: false }),
      }),
    );
    expect(past).toContain("Check-in for Monday, 2 November 2026");
    expect(past).toMatch(/name="checkedOn" value="2026-11-02"/);
  });

  it("writes the strong discomfort notice once, with the exact words, in the zone that is at 7 or more (es and en)", () => {
    const defaults = { sleepHours: null, sleepQuality: null, sessionEffort: null, digestiveTolerance: null, notes: null, discomforts: [{ zone: "knee" as const, intensity: 7 }, { zone: "neck" as const, intensity: 6 }] };
    const es_ = render("es", es, defaults);
    expect(es_.split("Anotaste una molestia fuerte. Considera parar y hablar con un profesional de la salud")).toHaveLength(2);
    expect(render("en", en, defaults).split("You noted a strong discomfort. Consider stopping and talking to a health professional")).toHaveLength(2);
    const zone = (html: string, id: string) => {
      const start = html.indexOf(`<fieldset id="${id}"`);
      return html.slice(start, html.indexOf("</fieldset>", start));
    };
    expect(zone(es_, "discomfort_knee")).toContain("Anotaste una molestia fuerte");
    expect(zone(es_, "discomfort_neck")).not.toContain("Anotaste");
    // The live region is in every zone that has a notice slot, empty or not, so a notice that comes later is announced
    expect(zone(es_, "discomfort_neck")).toContain('role="status"');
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
