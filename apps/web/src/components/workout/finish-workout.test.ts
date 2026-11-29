// @vitest-environment jsdom
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";
import type { FinishSummary } from "@/lib/finish-summary";

// Finishing cannot be undone: every finish control opens the same confirmation, and only its Yes sends the form, once (issue 327)

const mocks = vi.hoisted(() => ({ finish: vi.fn<(data: FormData) => Promise<void>>() }));
vi.mock("@/app/actions/workouts", () => ({ finishWorkoutAction: mocks.finish }));

import { FinishWorkout } from "./finish-workout";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has the dialog element but not its modal methods
const showModal = vi.fn(function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
});
HTMLDialogElement.prototype.showModal = showModal;

let root: Root;
let host: HTMLElement;
let settle: () => void;

beforeEach(() => {
  // Only the clock is fake, so a test can say how long after opening the answer comes
  vi.useFakeTimers({ toFake: ["Date"] });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  showModal.mockClear();
  mocks.finish.mockReset().mockImplementation(() => new Promise<void>((resolve) => (settle = resolve)));
});
afterEach(async () => {
  vi.useRealTimers();
  await act(async () => root.unmount());
  host.remove();
});

const planned: FinishSummary = { sets: 12, exercises: 5, planned: { lines: 7, pending: 2 } };

const element = (summary: FinishSummary, locale: "en" | "es", tone: "light" | "dark" = "light") =>
  createElement(NextIntlClientProvider, {
    locale,
    messages: locale === "en" ? en : es,
    timeZone: "UTC",
    onError: (error: Error) => {
      throw error;
    },
    children: createElement(FinishWorkout, { logId: "log1", summary, tone }),
  });

const show = (summary: FinishSummary = planned, locale: "en" | "es" = "es") => act(async () => root.render(element(summary, locale)));
const button = (name: string) => [...host.querySelectorAll("button")].find((candidate) => candidate.textContent === name)!;
const click = (name: string) => act(async () => button(name).click());
const dialog = () => host.querySelector("dialog");
/** Time to read the question: a Yes right after opening is ignored */
const read = () => vi.setSystemTime(Date.now() + 500);

describe("before hydration or without JavaScript", () => {
  it("draws only a disabled outlined button: no form and no dialog, so nothing can finish without the confirmation", () => {
    for (const tone of ["light", "dark"] as const) {
      const html = renderToString(element(planned, "en", tone));
      expect(html).toMatch(/<button type="button" disabled=""[^>]*>Finish workout<\/button>/);
      expect(html).not.toContain("<form");
      expect(html).not.toContain("<dialog");
      expect(html).not.toMatch(/\bbg-(?:accent|primary)\b/);
      expect(html).toContain(tone === "dark" ? "border-surface" : "border-royal");
    }
  });
});

describe("the confirmation", () => {
  it("opens as a modal dialog with the question, the summary and the warning, and sends nothing", async () => {
    await show();
    expect(dialog()).toBeNull();
    await click("Terminar entrenamiento");
    expect(showModal).toHaveBeenCalled();
    const title = document.getElementById(dialog()!.getAttribute("aria-labelledby")!)!;
    expect(title.textContent).toBe("¿Terminar el entrenamiento?");
    const described = dialog()!.getAttribute("aria-describedby")!;
    expect(document.getElementById(described)!.textContent).toBe("Registraste 12 series en 5 ejercicios. Quedan 2 ejercicios sin series.Después de terminar no se puede editar.");
    expect(button("Sí, terminar").className).toContain("bg-primary");
    expect(button("Seguir registrando").className).toContain("border-royal");
    // The focus starts on the safe answer
    expect(document.activeElement).toBe(button("Seguir registrando"));
    expect(mocks.finish).not.toHaveBeenCalled();
  });

  for (const [name, summary, spanish, english] of [
    ["one of each", { sets: 1, exercises: 1, planned: { lines: 2, pending: 1 } }, "Registraste 1 serie en 1 ejercicio. Queda 1 ejercicio sin series.", "You logged 1 set in 1 exercise. 1 exercise has no sets."],
    ["nothing left", { sets: 6, exercises: 2, planned: { lines: 2, pending: 0 } }, "Registraste 6 series en 2 ejercicios. Todos los ejercicios de la sesión tienen series.", "You logged 6 sets in 2 exercises. Every exercise of the session has sets."],
    ["a free workout", { sets: 3, exercises: 2, planned: null }, "Registraste 3 series en 2 ejercicios.", "You logged 3 sets in 2 exercises."],
    ["a session with only notes", { sets: 2, exercises: 1, planned: { lines: 0, pending: 0 } }, "Registraste 2 series en 1 ejercicio.", "You logged 2 sets in 1 exercise."],
    [
      "no sets in a session",
      { sets: 0, exercises: 0, planned: { lines: 3, pending: 3 } },
      "No registraste ninguna serie. La sesión quedará como hecha, sin pesos, y no podrás añadirlos después.",
      "You logged no sets. The session will count as done, with no weights, and you cannot add them later.",
    ],
    [
      "no sets in a free workout",
      { sets: 0, exercises: 0, planned: null },
      "No registraste ninguna serie. El entrenamiento quedará como hecho, sin pesos, y no podrás añadirlos después.",
      "You logged no sets. The workout will count as done, with no weights, and you cannot add them later.",
    ],
  ] as const) {
    it(`words ${name} in both languages`, async () => {
      await show(summary, "es");
      await click("Terminar entrenamiento");
      expect(dialog()!.querySelector("p")!.textContent).toBe(spanish);
      await click("Seguir registrando");
      await show(summary, "en");
      await click("Finish workout");
      expect(dialog()!.querySelector("p")!.textContent).toBe(english);
      expect(dialog()!.textContent).toContain("You cannot edit it after finishing.");
    });
  }

  it("shows the day of a log dated in the past next to the button and in the confirmation, and nothing of it otherwise (issue 325)", async () => {
    await show();
    await click("Terminar entrenamiento");
    expect(host.textContent).not.toContain("Registro con fecha");
    expect(dialog()!.textContent).not.toContain("Quedará con fecha");
    await click("Seguir registrando");
    await act(async () =>
      root.render(
        createElement(NextIntlClientProvider, {
          locale: "es",
          messages: es,
          timeZone: "UTC",
          children: createElement(FinishWorkout, { logId: "log1", summary: planned, tone: "light", pastDay: "lunes, 23 de noviembre de 2026" }),
        }),
      ),
    );
    expect(host.textContent).toContain("Registro con fecha lunes, 23 de noviembre de 2026");
    await click("Terminar entrenamiento");
    const described = document.getElementById(dialog()!.getAttribute("aria-describedby")!)!;
    expect(described.textContent).toContain("Quedará con fecha lunes, 23 de noviembre de 2026.");
  });

  it("cancel closes it, changes nothing and gives the focus back to the button that opened it", async () => {
    await show();
    await click("Terminar entrenamiento");
    await click("Seguir registrando");
    expect(dialog()).toBeNull();
    expect(mocks.finish).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button("Terminar entrenamiento"));
  });

  it("closes on Escape (the close event of the dialog) and on a tap on the background, sending nothing", async () => {
    await show();
    await click("Terminar entrenamiento");
    await act(async () => {
      dialog()!.dispatchEvent(new Event("close"));
    });
    expect(dialog()).toBeNull();
    await click("Terminar entrenamiento");
    await act(async () => dialog()!.querySelector("h2")!.click());
    expect(dialog()).not.toBeNull();
    await act(async () => dialog()!.click());
    expect(dialog()).toBeNull();
    expect(mocks.finish).not.toHaveBeenCalled();
  });

  it("sends the id of the workout when confirmed", async () => {
    await show();
    await click("Terminar entrenamiento");
    read();
    await click("Sí, terminar");
    expect(mocks.finish).toHaveBeenCalledTimes(1);
    expect([...mocks.finish.mock.calls[0]![0].entries()]).toEqual([["workoutLogId", "log1"]]);
    await act(async () => settle());
  });

  it("ignores a Yes that comes right after opening, as the second tap of a double tap would", async () => {
    await show();
    await click("Terminar entrenamiento");
    vi.setSystemTime(Date.now() + 499);
    await click("Sí, terminar");
    expect(mocks.finish).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
    expect(button("Sí, terminar").disabled).toBe(false);
    vi.setSystemTime(Date.now() + 1);
    await click("Sí, terminar");
    expect(mocks.finish).toHaveBeenCalledTimes(1);
    await act(async () => settle());
  });

  it("confirms a workout with no sets the same way", async () => {
    await show({ sets: 0, exercises: 0, planned: null });
    await click("Terminar entrenamiento");
    expect(mocks.finish).not.toHaveBeenCalled();
    read();
    await click("Sí, terminar");
    expect(mocks.finish).toHaveBeenCalledTimes(1);
    await act(async () => settle());
  });

  it("sends once on a double tap, and cannot be dismissed while it is being sent", async () => {
    await show();
    await click("Terminar entrenamiento");
    const form = dialog()!.querySelector("form")!;
    read();
    // Two submits before React draws again, then one more after it
    await act(async () => {
      form.requestSubmit();
      form.requestSubmit();
    });
    await act(async () => form.requestSubmit());
    expect(button("Sí, terminar").disabled).toBe(true);
    expect(button("Seguir registrando").disabled).toBe(true);
    const escape = new Event("cancel", { cancelable: true });
    await act(async () => {
      dialog()!.dispatchEvent(escape);
    });
    expect(escape.defaultPrevented).toBe(true);
    await act(async () => dialog()!.click());
    // A browser may close it anyway on a second Escape: it opens again while the answer is pending
    showModal.mockClear();
    await act(async () => {
      dialog()!.removeAttribute("open");
      dialog()!.dispatchEvent(new Event("close"));
    });
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(dialog()).not.toBeNull();
    await act(async () => settle());
    expect(mocks.finish).toHaveBeenCalledTimes(1);
  });

  it("closes when the action has answered and the page stays, so a failure message is not covered", async () => {
    await show();
    await click("Terminar entrenamiento");
    read();
    await click("Sí, terminar");
    await act(async () => settle());
    expect(dialog()).toBeNull();
    // And it can be tried again
    await click("Terminar entrenamiento");
    read();
    await click("Sí, terminar");
    expect(mocks.finish).toHaveBeenCalledTimes(2);
    await act(async () => settle());
  });
});
