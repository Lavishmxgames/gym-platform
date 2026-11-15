import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

// The sheets when the action answered with a problem. A server render cannot run an action, so the state that useActionState gives is set here.

const state = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock("react", async (original) => {
  const actual = (await original()) as Record<string, unknown>;
  return { ...actual, useActionState: () => [state.current, () => undefined, false] };
});
vi.mock("@/i18n/navigation", () => ({ Link: "a", usePathname: () => "/app/nutrition/log" }));
vi.mock("@/app/actions/nutrition-log", () => ({ saveLogEntryAction: async () => ({}), updateLogEntryAction: async () => ({}), addWaterAction: async () => ({}) }));

import { EntrySheet } from "./entry-sheet";
import { WaterSheet } from "./water-sheet";

const render = (locale: "es" | "en", node: ReactElement) =>
  renderToString(createElement(NextIntlClientProvider, { locale, messages: locale === "en" ? en : es, timeZone: "UTC", onError: (error: Error) => { throw error; }, children: node }));
const ALL = { kcal: true, macros: true, water: true } as const;
const entrySheet = (locale: "es" | "en") => render(locale, createElement(EntrySheet, { day: "2026-11-15", dayLabel: "Sunday", meal: "lunch", foods: [], visible: ALL, onClose: () => undefined }));
const waterSheet = (locale: "es" | "en") => render(locale, createElement(WaterSheet, { day: "2026-11-15", dayLabel: "Sunday", onClose: () => undefined }));

describe("the day window problem", () => {
  it("is shown in the add and edit entry sheet and in the water sheet, with the same fixed neutral sentence, in both languages", () => {
    state.current = { error: "invalid_input", fieldErrors: { day: "day_window" } };
    for (const [locale, text] of [["es", "Elige hoy o uno de los últimos 14 días."], ["en", "Choose today or one of the last 14 days."]] as const) {
      expect(entrySheet(locale)).toContain(text);
      expect(waterSheet(locale)).toContain(text);
    }
  });
  it("has no blame and no wording about something that is no longer possible", () => {
    expect(es.Nutrition.errors.day_window).not.toMatch(/ya no|no puedes|tarde/i);
    expect(en.Nutrition.errors.day_window).not.toMatch(/no longer|cannot|too late/i);
    expect(es.Nutrition.log.readOnly).not.toMatch(/ya no/i);
    expect(en.Nutrition.log.readOnly).not.toMatch(/no longer/i);
  });
  it("shows nothing for a sheet with no problem", () => {
    state.current = {};
    expect(entrySheet("en")).not.toContain("Choose today or one of the last 14 days.");
  });
  it("shows the safe unavailable message when the action had no session or no answer", () => {
    state.current = { error: "unavailable" };
    expect(entrySheet("en")).toContain("The service is not available right now.");
    expect(waterSheet("es")).toContain("El servicio no está disponible ahora.");
  });
});
