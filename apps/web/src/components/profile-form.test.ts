import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

vi.mock("@/app/actions/profile", () => ({ saveProfileAction: async () => ({}) }));

import { ProfileForm } from "./profile-form";

// The setting that hides the weight (ADR 0017): a labelled checkbox, described by its help, in a form that posts. It is drawn as a switch
// (issue 136) and keeps the same field name and meaning.

const initial = { display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: "UTC", hide_weight: false } as const;
const render = (locale: "en" | "es", messages: object, hideWeight: boolean) =>
  renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: createElement(ProfileForm, { initial: { ...initial, hide_weight: hideWeight }, timeZones: ["UTC"], email: "alex@example.com" }),
    }),
  );

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\:]/g, "\\$&");

describe("the hide weight setting", () => {
  for (const [locale, messages, label, help] of [
    ["en", en, "Do not show my weight", "Removes your weight"],
    ["es", es, "No mostrar mi peso", "Quita tu peso"],
  ] as const) {
    it(`is a checkbox with a visible label and a help linked by aria-describedby (${locale})`, () => {
      const html = render(locale, messages, false);
      const checkbox = html.match(/<input[^>]*name="hideWeight"[^>]*>/)?.[0] ?? "";
      expect(checkbox).toContain('type="checkbox"');
      expect(checkbox).not.toMatch(/\schecked/);
      const describedBy = checkbox.match(/aria-describedby="([^"]+)"/)?.[1];
      expect(describedBy).toBeTruthy();
      expect(html).toMatch(new RegExp(`<p id="${escape(describedBy!)}"[^>]*>${help}`));
      // The checkbox sits inside its label, so the whole line is the click target
      expect(html).toMatch(new RegExp(`<label[^>]*><input[^>]*name="hideWeight"[\\s\\S]*?${label}</span></label>`));
    });

    it(`is checked when the person already hides their weight (${locale})`, () => {
      expect(render(locale, messages, true).match(/<input[^>]*name="hideWeight"[^>]*>/)?.[0]).toMatch(/\schecked/);
    });
  }
});

describe("the profile and preferences form", () => {
  it("posts the same fields the old settings form did, as radios where a select was, with the chosen value checked", () => {
    const html = render("en", en, false);
    const radio = (name: string, value: string) => html.match(new RegExp(`<input[^>]*name="${name}"[^>]*value="${value}"[^>]*>`))?.[0] ?? "";
    expect(radio("weightUnit", "kg")).toContain('checked=""');
    expect(radio("weightUnit", "lb")).not.toContain("checked");
    expect(radio("locale", "en")).toContain('checked=""');
    expect(radio("locale", "es")).not.toContain("checked");
    expect(radio("distanceUnit", "km")).toContain('checked=""');
    expect(radio("distanceUnit", "mi")).toContain('type="radio"');
    expect(html).toContain('name="timeZone"');
    expect(html).toContain('name="displayName"');
    // Radios are grouped and named by a legend
    expect(html.match(/<fieldset/g)).toHaveLength(3);
    expect(html.match(/<legend/g)).toHaveLength(3);
  });

  it("starts the language on the language of the address, not on the stored one, so a switch in the menu then Save does not undo it", () => {
    // The stored language is es in these renders
    const inEnglish = render("en", en, false);
    expect(inEnglish.match(/<input[^>]*name="locale"[^>]*value="en"[^>]*>/)?.[0]).toContain('checked=""');
    expect(inEnglish.match(/<input[^>]*name="locale"[^>]*value="es"[^>]*>/)?.[0]).not.toContain("checked");
    const inSpanish = render("es", es, false);
    expect(inSpanish.match(/<input[^>]*name="locale"[^>]*value="es"[^>]*>/)?.[0]).toContain('checked=""');
    expect(inSpanish.match(/<input[^>]*name="locale"[^>]*value="en"[^>]*>/)?.[0]).not.toContain("checked");
  });

  it("is two cards and one filled save button, the only filled button of the form", () => {
    const html = render("en", en, false);
    expect(html.match(/<section\b/g)).toHaveLength(2);
    const buttons = html.match(/<button\b[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toContain("bg-primary");
    expect(buttons[0]).toContain('type="submit"');
    expect(html).toContain("Save changes");
  });

  it("shows the email with a link to the form that changes it, and no email form inside this form", () => {
    const html = render("en", en, false);
    expect(html).toContain("alex@example.com");
    expect(html).toMatch(/<a href="#change-email"[^>]*>Change email<\/a>/);
    expect(html.match(/<form\b/g)).toHaveLength(1);
  });

  it("draws the hide weight switch with a check inside the knob, so the state is not colour alone", () => {
    const html = render("en", en, true);
    const label = html.match(/<label[^>]*><input[^>]*name="hideWeight"[\s\S]*?<\/label>/)?.[0] ?? "";
    expect(label).toContain("<svg");
    expect(label).toContain("group-has-checked:block");
  });

  it("explains that the time zone sets the day of the check-in", () => {
    expect(render("en", en, false)).toContain("It sets the day of your check-in");
    expect(render("es", es, false)).toContain("Define el día de tu check-in");
  });
});
