// @vitest-environment jsdom
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

// The form of a planned line shows the amount, the weight and Save at once, the rest sits behind one named disclosure (issue 326).
// The free form keeps every field in view.

const mocks = vi.hoisted(() => ({ addSet: vi.fn(async (): Promise<{ saved?: boolean; error?: string }> => ({})) }));
vi.mock("@/app/actions/workouts", () => ({ addSetAction: mocks.addSet }));

import { SetForm, type PlannedLineOption } from "./set-form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Fictitious fixtures
const ids = { log: "00000000-0000-4000-8000-0000000000a1", line: "00000000-0000-4000-8000-0000000000b1", squat: "00000000-0000-4000-8000-0000000000c2", bar: "00000000-0000-4000-8000-0000000000d1" };
const bars = [{ id: ids.bar, name: "Olympic bar", weightKg: 20 }];
const exercises = [{ id: ids.squat, name: "Goblet squat", category: "strength", defaultBarId: null }];
const line: PlannedLineOption = { id: ids.line, exerciseId: ids.squat, name: "Goblet squat", measure: "reps", suggestedReps: 10, suggestedWeight: 22, weightOptional: false, barId: "" };

let root: Root;
let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  mocks.addSet.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function show(locale: "en" | "es", child: ReactElement) {
  act(() =>
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: locale === "en" ? en : es,
        timeZone: "UTC",
        onError: (error: Error) => {
          throw error;
        },
        children: child,
      }),
    ),
  );
}
const form = (locale: "en" | "es" = "en", overrides: Partial<PlannedLineOption> = {}) =>
  show(locale, createElement(SetForm, { workoutLogId: ids.log, exercises: [], bars, unit: "kg", nested: true, line: { ...line, ...overrides } }));

const control = (name: string) => host.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const labelOf = (name: string) => host.querySelector(`label[for="${CSS.escape(control(name).id)}"]`)?.textContent;
const hidden = (name: string) => control(name).closest("details") !== null;
const type = (name: string, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(control(name), value);
    control(name).dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("the form of a planned line (issue 326)", () => {
  for (const [locale, words] of [
    ["en", { reps: "Reps", weight: "Total weight (kg)", plates: "Weight of the plates (kg)", save: "Save", name: "Save set of Goblet squat", more: "Bar, unit and effort", effort: "effort 8" }],
    ["es", { reps: "Reps", weight: "Peso total (kg)", plates: "Peso de los discos (kg)", save: "Guardar", name: "Guardar serie de Goblet squat", more: "Barra, unidad y esfuerzo", effort: "esfuerzo 8" }],
  ] as const) {
    it(`shows the amount, the weight with its unit and Save, and keeps bar, mode, unit and effort behind one disclosure (${locale})`, () => {
      form(locale);
      expect(labelOf("reps")).toBe(words.reps);
      expect(labelOf("weightValue")).toBe(words.weight);
      expect(hidden("reps")).toBe(false);
      expect(hidden("weightValue")).toBe(false);
      for (const name of ["weightMode", "barId", "weightUnit", "rpe"]) expect(hidden(name), name).toBe(true);
      expect(host.querySelectorAll("details")).toHaveLength(1);
      expect(host.querySelector("details")!.open).toBe(false);
      const summary = host.querySelector("summary")!;
      expect(summary.textContent).toContain(words.more);
      // The name says which exercise, for a list of controls read out of context
      expect(summary.textContent).toContain("Goblet squat");
      const button = host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      expect(button.closest("details")).toBeNull();
      expect(button.textContent).toBe(words.save);
      expect(button.getAttribute("aria-label")).toBe(words.name);
      // Save comes right after the fields, before what is folded away
      expect(button.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it(`says in the closed disclosure that an effort is filled in, so nothing hidden is sent unseen (${locale})`, () => {
      form(locale);
      expect(host.querySelector("summary")!.textContent).not.toContain(words.effort);
      type("rpe", "8");
      expect(host.querySelector("summary")!.textContent).toContain(words.effort);
    });

    it(`names the weight in the unit and the mode chosen inside the disclosure (${locale})`, () => {
      form(locale);
      act(() => host.querySelector<HTMLInputElement>('input[name="weightMode"][value="plates"]')!.click());
      expect(labelOf("weightValue")).toBe(words.plates);
      act(() => {
        const unit = host.querySelector<HTMLSelectElement>('select[name="weightUnit"]')!;
        unit.value = "lb";
        unit.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(labelOf("weightValue")).toContain("(lb)");
    });
  }

  it("sends what is folded away with the set", () => {
    form("en", { barId: ids.bar, suggestedWeight: 60 });
    const data = new FormData(host.querySelector("form")!);
    expect(Object.fromEntries(["reps", "weightValue", "weightUnit", "weightMode", "barId", "rpe", "workoutExerciseId", "measure"].map((key) => [key, data.get(key)]))).toEqual({
      reps: "10",
      weightValue: "60",
      weightUnit: "kg",
      weightMode: "total",
      barId: ids.bar,
      rpe: "",
      workoutExerciseId: ids.line,
      measure: "reps",
    });
    // The total and the bar stay in view (ADR 0026)
    const total = host.querySelector(".bg-tint[aria-live]")!;
    expect(total.closest("details")).toBeNull();
    expect(total.textContent).toContain("Total 60 kg = 40 kg of plates + 20 kg of bar");
  });

  const submit = () => act(async () => void host.querySelector("form")!.requestSubmit());
  const details = () => host.querySelector("details")!;

  it("clears the effort once the set is saved, so the next set does not repeat it", async () => {
    mocks.addSet.mockResolvedValueOnce({ saved: true });
    form();
    type("rpe", "8");
    await submit();
    expect(mocks.addSet).toHaveBeenCalledTimes(1);
    expect(control("rpe").value).toBe("");
    expect(host.querySelector("summary")!.textContent).not.toContain("effort 8");
    expect(control("weightValue").value).toBe("22");
    expect(details().open).toBe(false);
  });

  it("keeps the effort and opens the disclosure when the error is about it", async () => {
    mocks.addSet.mockResolvedValueOnce({ error: "invalid_input" });
    form();
    type("rpe", "15");
    await submit();
    expect(control("rpe").value).toBe("15");
    expect(details().open).toBe(true);
  });

  it("opens the disclosure when the answer is about the bar", async () => {
    mocks.addSet.mockResolvedValueOnce({ error: "plates_required" });
    form();
    await submit();
    expect(details().open).toBe(true);
  });

  it("leaves the disclosure closed for an error about a field in view", async () => {
    mocks.addSet.mockResolvedValueOnce({ error: "invalid_input" });
    form();
    await submit();
    expect(details().open).toBe(false);
  });

  for (const [locale, label] of [["en", "Total weight (kg, optional)"], ["es", "Peso total (kg, opcional)"]] as const) {
    it(`says that the weight is optional on a bodyweight line (${locale})`, () => {
      form(locale, { weightOptional: true });
      expect(labelOf("weightValue")).toBe(label);
    });
  }

  it("names the amount after the measure of the line", () => {
    form("en", { measure: "seconds" });
    expect(labelOf("reps")).toBe("Seconds");
  });

  it("keeps every field of the free form in view, with its own button text", () => {
    show("en", createElement(SetForm, { workoutLogId: ids.log, exercises, bars, unit: "kg" }));
    expect(host.querySelector("details")).toBeNull();
    expect(labelOf("weightValue")).toBe("Total weight");
    const button = host.querySelector('button[type="submit"]')!;
    expect(button.textContent).toBe("Add set");
    expect(button.getAttribute("aria-label")).toBeNull();
  });
});

describe("the unit of the form (issue 338)", () => {
  const choose = (value: string) =>
    act(() => {
      const unit = host.querySelector<HTMLSelectElement>('select[name="weightUnit"]')!;
      unit.value = value;
      unit.dispatchEvent(new Event("change", { bubbles: true }));
    });

  it("converts a starting weight the person has not typed, and gives it back", () => {
    form();
    choose("lb");
    expect(control("weightValue").value).toBe("48.5");
    choose("kg");
    expect(control("weightValue").value).toBe("22");
  });

  it("takes the bar out in plates only, in the unit chosen", () => {
    form("en", { suggestedWeight: 100, barId: ids.bar });
    act(() => host.querySelector<HTMLInputElement>('input[name="weightMode"][value="plates"]')!.click());
    choose("lb");
    // 100 kg is 220.5 lb, and the 20 kg bar is worded 45 lb
    expect(control("weightValue").value).toBe("175.5");
  });

  it("never leaves a suggestion that covered the bar just under it", () => {
    // 20 kg is 44.1 lb, and the 20 kg bar is worded 45 lb
    form("en", { suggestedWeight: 20, barId: ids.bar });
    choose("lb");
    expect(control("weightValue").value).toBe("45");
    choose("kg");
    expect(control("weightValue").value).toBe("20");
  });

  it("follows a change of bar made after the unit, and keeps the unit", () => {
    form("en", { suggestedWeight: 100 });
    choose("lb");
    act(() => host.querySelector<HTMLInputElement>('input[name="weightMode"][value="plates"]')!.click());
    expect(control("weightValue").value).toBe("220.5");
    act(() => host.querySelector<HTMLInputElement>(`input[name="barId"][value="${ids.bar}"]`)!.click());
    expect(control("weightValue").value).toBe("175.5");
  });

  it("never changes a number the person typed", () => {
    form();
    type("weightValue", "30");
    choose("lb");
    expect(control("weightValue").value).toBe("30");
  });
});

describe("a starting weight keeps its unit (issue 344)", () => {
  const choose = (value: string) =>
    act(() => {
      const unit = host.querySelector<HTMLSelectElement>('select[name="weightUnit"]')!;
      unit.value = value;
      unit.dispatchEvent(new Event("change", { bubbles: true }));
    });
  const plates = () => act(() => host.querySelector<HTMLInputElement>('input[name="weightMode"][value="plates"]')!.click());
  const total = () => act(() => host.querySelector<HTMLInputElement>('input[name="weightMode"][value="total"]')!.click());
  const unitSelect = () => host.querySelector<HTMLSelectElement>('select[name="weightUnit"]')!.value;
  const page = (unit: "kg" | "lb", overrides: Partial<PlannedLineOption>) =>
    show("en", createElement(SetForm, { workoutLogId: ids.log, exercises: [], bars, unit, nested: true, line: { ...line, ...overrides } }));
  // 45 lb typed once, read by a person who works in kilograms: 20.5 kg
  const inKg: Partial<PlannedLineOption> = { suggestedWeight: null, lastWeight: { status: "found", weight: 20.5, otherUnitWeight: 45, barIncluded: false, day: "Nov 1, 2026", prefill: true } };
  const inLb: Partial<PlannedLineOption> = { suggestedWeight: null, lastWeight: { status: "found", weight: 45, otherUnitWeight: 20.5, barIncluded: false, day: "Nov 1, 2026", prefill: true } };

  it("gives a last weight back as it was logged, without rounding it twice", () => {
    page("kg", inKg);
    expect(control("weightValue").value).toBe("20.5");
    choose("lb");
    expect(control("weightValue").value).toBe("45");
    choose("kg");
    expect(control("weightValue").value).toBe("20.5");
  });

  it("keeps the decimals of a last weight that already covers its bar, in total and in plates only", () => {
    // A 7 kg bar is 15.43 lb, and 15.45 lb on it was logged once
    const technique = [{ id: ids.bar, name: "Technique bar", weightKg: 7 }];
    show("en", createElement(SetForm, { workoutLogId: ids.log, exercises: [], bars: technique, unit: "kg", nested: true, line: { ...line, barId: ids.bar, suggestedWeight: null, lastWeight: { status: "found", weight: 7.008, otherUnitWeight: 15.45, barIncluded: true, day: "Nov 1, 2026", prefill: true } } }));
    choose("lb");
    expect(control("weightValue").value).toBe("15.45");
    plates();
    expect(Number(control("weightValue").value)).toBeCloseTo(0.018, 3);
  });

  it("raises a last weight to the bar when the other unit falls under it", () => {
    page("kg", { barId: ids.bar, suggestedWeight: null, lastWeight: { status: "found", weight: 20, otherUnitWeight: 44, barIncluded: false, day: "Nov 1, 2026", prefill: true } });
    choose("lb");
    expect(control("weightValue").value).toBe("45");
  });

  it("follows the unit of the person while nothing was touched", () => {
    page("kg", inKg);
    page("lb", inLb);
    expect(unitSelect()).toBe("lb");
    expect(control("weightValue").value).toBe("45");
  });

  it("keeps its unit in a touched form when the unit of the person changes, and reads the next change right", () => {
    page("kg", inKg);
    plates();
    page("lb", inLb);
    expect(unitSelect()).toBe("kg");
    expect(control("weightValue").value).toBe("20.5");
    total();
    expect(control("weightValue").value).toBe("20.5");
    choose("lb");
    expect(control("weightValue").value).toBe("45");
  });

  it("reads a prescribed starting weight right after the unit of the person changed", () => {
    page("kg", { suggestedWeight: 100 });
    plates();
    page("lb", { suggestedWeight: 220 });
    total();
    expect(control("weightValue").value).toBe("100");
    choose("lb");
    expect(control("weightValue").value).toBe("220.5");
  });

  it("keeps the unit of a number the person typed", () => {
    page("kg", inKg);
    type("weightValue", "30");
    page("lb", inLb);
    expect(unitSelect()).toBe("kg");
    expect(control("weightValue").value).toBe("30");
  });

  it("leaves the field empty when the other unit cannot hold the number", () => {
    page("kg", { suggestedWeight: null, lastWeight: { status: "found", weight: 1500, otherUnitWeight: 3307, barIncluded: false, day: "Nov 1, 2026", prefill: true } });
    choose("lb");
    expect(control("weightValue").value).toBe("");
  });
});

describe("the time of a distance", () => {
  it("is asked only for a set in meters, in both languages", () => {
    form("en");
    expect(control("durationMinutes")).toBeNull();
    form("es", { measure: "meters", suggestedReps: 2000, weightOptional: true });
    expect(labelOf("durationMinutes")).toBe("Minutos");
    expect(labelOf("durationSecs")).toBe("Segundos");
    expect(control("reps").getAttribute("max")).toBe("500000");
    expect(hidden("durationMinutes")).toBe(false);
  });
});

describe("the time of a distance (issue 193)", () => {
  const run = { id: ids.squat, name: "Long run", category: "conditioning", defaultBarId: null, defaultMeasure: "meters" as const, equipment: "bodyweight" };
  const other = { id: ids.line, name: "Recovery run", category: "conditioning", defaultBarId: null, defaultMeasure: "meters" as const, equipment: "bodyweight" };
  const free = () => show("en", createElement(SetForm, { workoutLogId: ids.log, exercises: [run, other], bars, unit: "kg" }));
  const submit = () => act(async () => void host.querySelector("form")!.requestSubmit());
  const times = () => [control("durationMinutes").value, control("durationSecs").value];

  it("is cleared once the set is saved, and kept when it was not", async () => {
    free();
    type("durationMinutes", "1");
    type("durationSecs", "20");
    mocks.addSet.mockResolvedValueOnce({ error: "invalid_input" });
    await submit();
    expect(times()).toEqual(["1", "20"]);
    mocks.addSet.mockResolvedValueOnce({ saved: true });
    await submit();
    expect(times()).toEqual(["", ""]);
  });

  it("is cleared when the exercise changes", () => {
    free();
    type("durationMinutes", "29");
    act(() => {
      const select = host.querySelector<HTMLSelectElement>('select[name="exerciseId"]')!;
      select.value = ids.line;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(times()).toEqual(["", ""]);
  });

  it("is not sent when it makes no sense, and the form says why", async () => {
    free();
    type("durationSecs", "75");
    await submit();
    expect(mocks.addSet).not.toHaveBeenCalled();
    expect(host.textContent).toContain(en.Log.errors.invalid_time);
  });

  it("marks the weight of a free run as optional", () => {
    free();
    expect(labelOf("weightValue")).toBe("Total weight (kg, optional)");
    expect(control("weightValue").required).toBe(false);
  });
});

describe("a typed weight and a distance (issue 193)", () => {
  const squat = { id: ids.squat, name: "Squat", category: "strength", defaultBarId: null, equipment: "barbell" };
  const run = { id: ids.line, name: "Long run", category: "conditioning", defaultBarId: null, defaultMeasure: "meters" as const, equipment: "bodyweight" };
  const choose = (name: string, value: string) =>
    act(() => {
      const select = host.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!;
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  const free = (exercises: (typeof squat | typeof run)[]) => show("en", createElement(SetForm, { workoutLogId: ids.log, exercises, bars, unit: "kg" }));

  it("does not follow into a run, so it is not stored unnoticed", () => {
    free([squat, run]);
    type("weightValue", "100");
    choose("exerciseId", ids.line);
    expect(control("weightValue").value).toBe("");
  });

  it("is cleared when the measure turns into a distance that needs none, and kept otherwise", () => {
    free([{ ...squat, category: "conditioning" }]);
    type("weightValue", "40");
    choose("measure", "seconds");
    expect(control("weightValue").value).toBe("40");
    choose("measure", "meters");
    expect(control("weightValue").value).toBe("");
  });
});
