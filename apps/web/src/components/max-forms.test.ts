import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

vi.mock("@/app/actions/maxes", () => ({ addMaxAction: async () => ({}), saveEstimateAction: async () => ({}), correctMaxAction: async () => ({}) }));

import { MaxCorrectionForm } from "./max-correction-form";
import { MaxForms } from "./max-forms";

const exercise = { id: "00000000-0000-4000-8000-0000000000c1", name: "Press de banca", category: "strength", defaultBarId: null };
const bars = [{ id: "00000000-0000-4000-8000-0000000000d1", name: "Olympic", weightKg: 20 }];

const render = (locale: "en" | "es", messages: object, child: ReturnType<typeof createElement>) =>
  renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: child,
    }),
  );

const forms = (html: string) => html.match(/<form[\s\S]*?<\/form>/g) ?? [];

describe("max forms, server rendered", () => {
  for (const [locale, messages, hint] of [
    ["en", en, "To save the estimate enter the weight and the reps (1 to 12)"],
    ["es", es, "Para guardar la estimación escribe el peso y las repeticiones (de 1 a 12)"],
  ] as const) {
    it(`explains why the estimate button is disabled and links the hint to it (${locale})`, () => {
      const html = render(locale, messages, createElement(MaxForms, { exercises: [exercise], bars, unit: "kg", today: "2026-11-04" }));
      const [, estimate] = forms(html);
      const button = estimate?.match(/<button[^>]*type="submit"[^>]*>/)?.[0] ?? "";
      expect(button).toMatch(/disabled/);
      const describedBy = button.match(/aria-describedby="([^"]+)"/)?.[1];
      expect(describedBy).toBeTruthy();
      // The element with that id is visible text with the explanation, not a title or a hidden node
      const hintTag = estimate?.match(new RegExp(`<p id="${describedBy}"[^>]*>([^<]*)</p>`));
      expect(hintTag?.[1]).toBe(hint);
      expect(hintTag?.[0]).not.toMatch(/hidden|sr-only/);
    });

    it(`keeps every field at text-base and min-h-13 (52 px), with a name and no GET path (${locale})`, () => {
      const html = render(locale, messages, createElement(MaxForms, { exercises: [exercise], bars, unit: "lb", today: "2026-11-04" }));
      expect(forms(html)).toHaveLength(2);
      for (const tag of html.match(/<(input|select)\b[^>]*>/g) ?? []) {
        if (/type="hidden"/.test(tag)) continue;
        // The radios of the bar selector are hidden, their labels are the buttons (bar-selector.test.ts)
        if (/type="radio"/.test(tag) && /class="sr-only"/.test(tag)) continue;
        expect(tag, tag).toMatch(/min-h-13/);
        expect(tag, tag).toMatch(/text-base/);
      }
      for (const form of html.match(/<form[^>]*>/g) ?? []) expect(form).not.toMatch(/method="get"/i);
    });

    it(`sends by hand with method post and no action prop, so React does not reset the selects, and waits for hydration (${locale})`, () => {
      const html = render(locale, messages, createElement(MaxForms, { exercises: [exercise], bars, unit: "lb", today: "2026-11-04" }));
      for (const form of html.match(/<form[^>]*>/g) ?? []) {
        expect(form).toMatch(/method="post"/i);
        expect(form).not.toMatch(/saction=/i);
      }
      // Until hydration the submit buttons are disabled, so the Enter key cannot submit a GET
      for (const button of html.match(/<button[^>]*type="submit"[^>]*>/g) ?? []) expect(button).toMatch(/disabled/);
    });
  }

  it("has no convert button until the unit is changed, and the unit select is next to the weight", () => {
    const html = render("en", en, createElement(MaxForms, { exercises: [exercise], bars, unit: "kg", today: "2026-11-04" }));
    expect(html).not.toMatch(/Convert \d/);
    expect(html).toMatch(/name="weightValue"/);
    expect(html).toMatch(/name="weightUnit"/);
  });

  it("renders the correction form with the exercise out of the form and the old values as the start", () => {
    const html = render(
      "es",
      es,
      createElement(MaxCorrectionForm, {
        correctsId: "00000000-0000-4000-8000-0000000000e1",
        bars,
        initial: { value: "80", unit: "lb", barId: "", day: "2026-11-04", source: "test" },
        today: "2026-11-04",
        unit: "kg",
      }),
    );
    expect(html).toMatch(/name="correctsId"/);
    expect(html).not.toMatch(/name="exerciseId"/);
    expect(html).toMatch(/value="80"/);
    expect(html).toMatch(/<option value="lb" selected/);
    expect(html).toContain("Guarda un máximo nuevo que reemplaza a este");
    expect(html).toContain("la corrección no será el máximo actual");
    const form = html.match(/<form[^>]*>/)?.[0] ?? "";
    expect(form).toMatch(/method="post"/i);
    expect(form).not.toMatch(/saction=/i);
  });
});
