// @vitest-environment jsdom
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";
import type { PastSessionModel } from "./types";

// Choosing the day of a past session (issue 325): the button only names a day the form will really send, also for what was chosen or
// typed before the page was interactive, and the date field never blocks the other choices. Fictitious days only.

vi.mock("@/app/actions/workouts", () => ({ startPlannedWorkoutAction: () => undefined }));

import { PastSessionStart } from "./past-session-start";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const past: PastSessionModel = {
  planned: { day: "2026-11-23", text: "Monday Nov 23", short: "Nov 23" },
  today: { day: "2026-11-28", text: "Saturday Nov 28", short: "Nov 28" },
  min: "2026-11-02",
  minText: "November 2",
  maxText: "November 28",
};

const element = (locale: "en" | "es") =>
  createElement(NextIntlClientProvider, {
    locale,
    messages: locale === "en" ? en : es,
    timeZone: "UTC",
    onError: (error: Error) => {
      throw error;
    },
    children: createElement(PastSessionStart, { workoutId: "w1", programId: "p1", past }),
  });

let host: HTMLElement;
let root: Root | null;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = null;
});
afterEach(() => {
  act(() => root?.unmount());
  host.remove();
});

const radio = (value: string) => host.querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`)!;
const date = () => host.querySelector<HTMLInputElement>('input[type="date"]')!;
const button = () => host.querySelector("button")!.textContent;
const sent = () => Object.fromEntries(new FormData(host.querySelector("form")!));
const serve = (locale: "en" | "es" = "en") => {
  host.innerHTML = renderToString(element(locale));
};
const hydrate = (locale: "en" | "es" = "en") =>
  act(async () => {
    root = hydrateRoot(host, element(locale));
  });
const open = async () => {
  serve();
  await hydrate();
};
const type = (value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(date(), value);
    date().dispatchEvent(new Event("input", { bubbles: true }));
  });
const choose = (value: string) => act(() => radio(value).click());

describe("before the page is interactive, or without JavaScript", () => {
  it("names no day on the button, so it never names another day than the one sent", () => {
    for (const [locale, words] of [["en", "Start log"], ["es", "Empezar registro"]] as const) {
      serve(locale);
      expect(button()).toBe(words);
    }
  });

  it("sends the typed date along with the chosen radio, for the server to refuse a mismatch", () => {
    serve();
    date().value = "2026-11-10";
    expect(sent()).toMatchObject({ day: "2026-11-23", otherDay: "2026-11-10" });
  });
});

describe("when the page becomes interactive", () => {
  it("names the planned day when nothing was touched", async () => {
    await open();
    expect(button()).toBe("Start log for Nov 23");
  });

  it("takes a date typed before, with the default still chosen, as the day: the radio and the button follow it", async () => {
    serve();
    date().value = "2026-11-10";
    await hydrate();
    expect(radio("other").checked).toBe(true);
    expect(button()).toBe("Start log for Nov 10");
    expect(sent()).toMatchObject({ day: "other", otherDay: "2026-11-10" });
  });

  it("reads a radio chosen before", async () => {
    serve();
    radio("2026-11-28").checked = true;
    await hydrate();
    expect(radio("2026-11-28").checked).toBe(true);
    expect(button()).toBe("Start log for Nov 28");
  });

  it("names no day when today was chosen and another date typed, and keeps both for the server to ask", async () => {
    serve();
    radio("2026-11-28").checked = true;
    date().value = "2026-11-10";
    await hydrate();
    expect(button()).toBe("Start log");
    expect(sent()).toMatchObject({ day: "2026-11-28", otherDay: "2026-11-10" });
  });
});

describe("the date field", () => {
  it("chooses another day when a date is written, and names it", async () => {
    await open();
    type("2026-11-05");
    expect(radio("other").checked).toBe(true);
    expect(date().required).toBe(true);
    expect(button()).toBe("Start log for Nov 5");
  });

  it("is emptied when the planned day or today is chosen, so a date out of range never blocks them", async () => {
    await open();
    for (const [value, words] of [["2026-11-28", "Start log for Nov 28"], ["2026-11-23", "Start log for Nov 23"]] as const) {
      type("2020-01-01");
      expect(button()).toBe("Start log");
      expect(host.querySelector("form")!.checkValidity()).toBe(false);
      choose(value);
      expect(date().value).toBe("");
      expect(date().required).toBe(false);
      expect(host.querySelector("form")!.checkValidity()).toBe(true);
      expect(button()).toBe(words);
      expect(sent()).toMatchObject({ day: value, otherDay: "" });
    }
  });

  it("is required for another day with no date, and the button names none", async () => {
    await open();
    choose("other");
    expect(date().required).toBe(true);
    expect(button()).toBe("Start log");
  });
});
