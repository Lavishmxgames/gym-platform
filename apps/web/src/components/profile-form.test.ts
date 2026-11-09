import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

vi.mock("@/app/actions/profile", () => ({ saveProfileAction: async () => ({}) }));

import { ProfileForm } from "./profile-form";

// The setting that hides the weight (ADR 0017): a labelled checkbox, described by its help, in a form that posts.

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
      children: createElement(ProfileForm, { initial: { ...initial, hide_weight: hideWeight }, timeZones: ["UTC"], saved: false }),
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
