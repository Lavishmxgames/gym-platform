import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

vi.mock("@/app/actions/check-in", () => ({ saveWeeklyWeightAction: async () => ({}) }));

import { WeeklyWeightForm } from "./weekly-weight-form";

// The weekly weight form is sent from a handler once React hydrates. Before that a native submit would be a GET with
// the weight in the address, so the server markup must be a POST form with a disabled button.

type Props = Parameters<typeof WeeklyWeightForm>[0];
const render = (locale: "en" | "es", messages: object, props: Partial<Props> = {}) =>
  renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: createElement(WeeklyWeightForm, { unit: "kg", reminderDue: false, lastWeight: null, ...props }),
    }),
  );

describe("weekly weight form", () => {
  for (const [locale, messages] of [["en", en], ["es", es]] as const) {
    it(`renders a POST form with one disabled submit button, no GET path (${locale})`, () => {
      const html = render(locale, messages);
      const form = html.match(/<form[^>]*>/)?.[0] ?? "";
      expect(form).toMatch(/method="post"/i);
      expect(form).not.toMatch(/method="get"/i);
      expect(form).not.toMatch(/\saction=/i);
      const submits = html.match(/<button[^>]*type="submit"[^>]*>/g) ?? [];
      expect(submits).toHaveLength(1);
      expect(submits[0]).toMatch(/disabled/);
    });

    it(`has a labelled weight field and unit in kg and lb (${locale})`, () => {
      const html = render(locale, messages);
      // The label points at the input with for and id, and the input is described by the status and the conversion note
      const label = html.match(/<label for="([^"]+)"[^>]*>(Body weight|Peso corporal)<\/label>/);
      expect(label).not.toBeNull();
      expect(html).toMatch(new RegExp(`<input id="${label![1]}"[^>]*aria-describedby="[^"]+"[^>]*name="weightValue"`));
      expect(html).toMatch(/<select[^>]*name="weightUnit"/);
      expect(html).toContain('<option value="kg"');
      expect(html).toContain('<option value="lb"');
    });
  }

  it("shows the reminder only when it is due (issue 82)", () => {
    expect(render("en", en, { reminderDue: true })).toContain("You have not entered your weight in the last 7 days");
    expect(render("es", es, { reminderDue: true })).toContain("No has anotado tu peso en los últimos 7 días");
    expect(render("en", en, { reminderDue: false })).not.toContain("You have not entered your weight");
    expect(render("es", es, { reminderDue: false })).not.toContain("No has anotado tu peso");
  });

  it("preselects the unit of the profile", () => {
    expect(render("en", en, { unit: "lb" })).toMatch(/<option value="lb" selected="">/);
    expect(render("en", en, { unit: "kg" })).toMatch(/<option value="kg" selected="">/);
  });

  it("limits the number to 500 kg, which is 1102 lb (500 kg is 1102.3 lb) and never above", () => {
    expect(render("en", en, { unit: "kg" })).toMatch(/max="500"/);
    expect(render("en", en, { unit: "lb" })).toMatch(/max="1102"/);
    expect(1102 * 0.45359237).toBeLessThanOrEqual(500);
    expect(1103 * 0.45359237).toBeGreaterThan(500);
  });

  it("shows the last weight when there is one", () => {
    expect(render("en", en, { lastWeight: { text: "72.5 kg", day: "Nov 2, 2026" } })).toContain("Last weight: 72.5 kg on Nov 2, 2026");
    expect(render("en", en)).not.toContain("Last weight");
  });

  describe("for a person who hides their weight (ADR 0017)", () => {
    const shown = { reminderDue: true, lastWeight: { text: "72.5 kg", day: "Nov 2, 2026" } };

    for (const [locale, messages, summary] of [
      ["en", en, "Log my weight (optional)"],
      ["es", es, "Anotar mi peso (opcional)"],
    ] as const) {
      it(`collapses the form behind an optional line, with no reminder and no last weight (${locale})`, () => {
        const html = render(locale, messages, { ...shown, optional: true });
        expect(html).toMatch(/<details[^>]*>\s*<summary[^>]*>/);
        expect(html).not.toMatch(/<details[^>]*\sopen/);
        expect(html).toContain(summary);
        expect(html).not.toMatch(/You have not entered your weight|No has anotado tu peso/);
        expect(html).not.toMatch(/Last weight|Último peso/);
        expect(html).not.toContain("72.5");
        expect(html).not.toContain('id="weight-title"');
      });

      it(`keeps one POST form and one disabled submit inside (${locale})`, () => {
        const html = render(locale, messages, { optional: true });
        expect(html.match(/<form[^>]*>/)?.[0]).toMatch(/method="post"/i);
        expect(html.match(/<button[^>]*type="submit"[^>]*>/g) ?? []).toHaveLength(1);
      });
    }

    it("says in the help that it does not appear on the dashboard", () => {
      expect(render("en", en, { optional: true })).toContain("It does not appear on your dashboard");
    });

    it("is the same form as before when the person shows their weight", () => {
      const html = render("en", en, { ...shown, optional: false });
      expect(html).not.toContain("<details");
      expect(html).toContain("You have not entered your weight");
      expect(html).toContain("Last weight: 72.5 kg on Nov 2, 2026");
    });
  });
});
