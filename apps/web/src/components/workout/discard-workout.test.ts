import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

vi.mock("@/app/actions/workouts", () => ({ discardWorkoutAction: () => undefined }));

import { DiscardWorkout } from "./discard-workout";

const render = (element: ReactElement, locale: "en" | "es" = "en") =>
  renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === "es" ? es : en,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: element,
    }),
  );
const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const filled = (html: string) => [...html.matchAll(/<(?:a|button)\b[^>]*\bbg-(?:accent|primary)\b[^>]*>[\s\S]*?<\/(?:a|button)>/g)].length;
const control = (sets: number, tone: "light" | "dark" = "light", locale: "en" | "es" = "en") => render(createElement(DiscardWorkout, { logId: "log1", sets, tone }), locale);

describe("the discard control of an open workout", () => {
  it("with no sets is one outlined submit button in a POST form, with an icon and the word, and no confirmation", () => {
    const html = control(0);
    expect(html.match(/<form\b/g)).toHaveLength(1);
    expect(html).not.toContain("<details");
    expect(html).toMatch(/<button type="submit"[^>]*min-h-11[^>]*>[\s\S]*<svg[^>]*aria-hidden="true"[\s\S]*Discard this log/);
    expect(html).toContain('name="workoutLogId" value="log1"');
    expect(html).not.toContain('name="confirm"');
    expect(html).not.toMatch(/<a\b/);
    expect(filled(html)).toBe(0);
  });

  it("with sets opens the confirmation in the same card with a native details: question with the count, Yes and Cancel", () => {
    const html = control(4);
    expect(html).toMatch(/<details class="group">\s*<summary[^>]*min-h-11/);
    expect(plain(html)).toContain("Discard this log? 4 logged sets are lost");
    expect(plain(html)).toContain("Yes, discard");
    expect(plain(html)).toContain("Cancel");
    expect(html).toContain('name="confirm" value="yes"');
    expect(html).not.toMatch(/<details[^>]* open/);
    // Only the Yes form exists: the first tap posts nothing, it just opens the details
    expect(html.match(/<form\b/g)).toHaveLength(1);
    expect(html.indexOf("<summary")).toBeLessThan(html.indexOf("<form"));
    expect(filled(html)).toBe(0);
  });

  it("counts one set in the singular, and speaks Spanish", () => {
    expect(plain(control(1))).toContain("1 logged set is lost");
    const spanish = plain(control(3, "light", "es"));
    expect(spanish).toContain("Descartar este registro");
    expect(spanish).toContain("¿Descartar este registro? Se pierden 3 series registradas");
    expect(spanish).toContain("Sí, descartar");
    expect(spanish).toContain("Cancelar");
    expect(plain(control(1, "light", "es"))).toContain("Se pierde 1 serie registrada");
  });

  it("uses the light outline on the navy cards and the danger outline on light ones, never a fill", () => {
    expect(control(2, "dark").match(/border-surface/g)?.length).toBeGreaterThanOrEqual(2);
    expect(control(2, "light")).toContain("border-danger");
    expect(control(0, "dark")).toContain("border-surface");
    for (const sets of [0, 2]) for (const tone of ["light", "dark"] as const) expect(filled(control(sets, tone))).toBe(0);
  });
});
