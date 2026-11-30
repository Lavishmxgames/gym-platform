// @vitest-environment jsdom
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const mocks = vi.hoisted(() => ({ addSet: vi.fn(async () => ({})), addMax: vi.fn(async () => ({})) }));
vi.mock("@/app/actions/workouts", () => ({ addSetAction: mocks.addSet }));
vi.mock("@/app/actions/maxes", () => ({ addMaxAction: mocks.addMax, saveEstimateAction: async () => ({}), correctMaxAction: async () => ({}) }));

import { MaxForms } from "./max-forms";
import { SetForm } from "./set-form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Fictitious fixtures: ids are made up, names are the ones the database ships
const ids = {
  log: "00000000-0000-4000-8000-0000000000a1",
  bench: "00000000-0000-4000-8000-0000000000c1",
  squat: "00000000-0000-4000-8000-0000000000c2",
  olympic: "00000000-0000-4000-8000-0000000000d1",
  women: "00000000-0000-4000-8000-0000000000d2",
  mine: "00000000-0000-4000-8000-0000000000d3",
};
const bars = [
  { id: ids.olympic, name: "Olympic bar", weightKg: 20 },
  { id: ids.women, name: "Women olympic bar", weightKg: 15 },
  { id: ids.mine, name: "Mi barra del garaje", weightKg: 12 },
];
const exercises = [
  { id: ids.bench, name: "Bench press", category: "strength", defaultBarId: ids.olympic },
  { id: ids.squat, name: "Goblet squat", category: "strength", defaultBarId: null },
];

const wrap = (locale: "en" | "es", child: ReactElement) =>
  createElement(NextIntlClientProvider, {
    locale,
    messages: locale === "en" ? en : es,
    timeZone: "UTC",
    onError: (error: Error) => {
      throw error;
    },
    children: child,
  });

let root: Root;
let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  mocks.addSet.mockClear();
  mocks.addMax.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function show(locale: "en" | "es", child: ReactElement) {
  act(() => root.render(wrap(locale, child)));
}

const setForm = (unit: "kg" | "lb" = "kg", extra: Partial<Parameters<typeof SetForm>[0]> = {}) =>
  createElement(SetForm, { workoutLogId: ids.log, exercises, bars, unit, ...extra });

const radios = (name: string) => [...host.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${name}"]`)];
const choose = (name: string, value: string) => {
  const radio = radios(name).find((candidate) => candidate.value === value);
  if (!radio) throw new Error(`no ${name} radio with value ${value}`);
  act(() => radio.click());
};
const type = (name: string, value: string) => {
  const input = host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const summary = () => host.querySelector(".bg-tint[aria-live]")?.textContent ?? "";
const posted = () => {
  const data = new FormData(host.querySelector("form")!);
  return Object.fromEntries(["weightMode", "barId", "weightValue", "weightUnit"].map((key) => [key, data.get(key)]));
};

describe("the bar selector, server rendered", () => {
  for (const locale of ["es", "en"] as const) {
    const html = renderToString(wrap(locale, setForm("lb")));

    it(`draws two radio groups with legends, native radios and 44 px labels (${locale})`, () => {
      expect(html.match(/<fieldset/g)).toHaveLength(2);
      expect(html.match(/<legend/g)).toHaveLength(2);
      expect(html.match(/type="radio"[^>]*name="weightMode"/g)).toHaveLength(2);
      // No bar plus the three bars of the fixture
      expect(html.match(/type="radio"[^>]*name="barId"/g)).toHaveLength(4);
      const labels = html.match(/<label[^>]*group[^>]*>/g) ?? [];
      expect(labels).toHaveLength(6);
      for (const label of labels) {
        expect(label).toMatch(/min-h-11/);
        expect(label).toMatch(/text-base/);
        expect(label).toMatch(/has-checked:font-semibold/);
        expect(label).toMatch(/has-focus-visible:outline-2/);
      }
      // The chosen option has a check icon, not only a colour
      expect(html.match(/group-has-checked:inline/g)?.length).toBe(6);
      expect(html).not.toMatch(/style=/);
    });

    it(`starts on the total, with the bar of the exercise and an honest hint (${locale})`, () => {
      expect(html).toMatch(/name="weightMode" checked="" value="total"/);
      expect(html).toMatch(new RegExp(`name="barId" checked="" value="${ids.olympic}"`));
      expect(html).toContain(locale === "es" ? "El número que escribes ya incluye la barra" : "The number you type already includes the bar");
    });
  }

  it("shows the nominal pounds of the standard bars and the translated names in Spanish", () => {
    const html = renderToString(wrap("es", setForm("lb")));
    expect(html).toContain("Barra olímpica 45\u00a0lb");
    expect(html).toContain("Barra olímpica femenina 35\u00a0lb");
    expect(html).not.toContain("44.09");
    expect(html).not.toContain("33.07");
    expect(html).toContain("Mi barra del garaje 26.5\u00a0lb");
    expect(html).toContain("Total en la barra");
    expect(html).toContain("Solo discos");
  });

  it("shows kilograms as stored and the English names", () => {
    const html = renderToString(wrap("en", setForm("kg")));
    expect(html).toContain("Olympic bar 20\u00a0kg");
    expect(html).toContain("Women&#x27;s olympic bar 15\u00a0kg");
    expect(html).toContain("Total on the bar");
    expect(html).toContain("Plates only");
  });

  it("keeps the same bar keys in Spanish and English", () => {
    const keys = (value: unknown, prefix = ""): string[] =>
      typeof value === "object" && value !== null ? Object.entries(value).flatMap(([key, inner]) => keys(inner, `${prefix}${key}.`)) : [prefix];
    expect(keys(es.BarSelector).sort()).toEqual(keys(en.BarSelector).sort());
  });
});

describe("the set form with the bar selector", () => {
  it("shows the live total = plates + bar, and posts the values the server reads", () => {
    show("en", setForm("kg"));
    type("weightValue", "100");
    expect(summary()).toContain("Total 100 kg = 80 kg of plates + 20 kg of bar");
    expect(posted()).toEqual({ weightMode: "total", barId: ids.olympic, weightValue: "100", weightUnit: "kg" });
  });

  it("plates only adds the bar to what is typed", () => {
    show("en", setForm("kg"));
    type("weightValue", "80");
    choose("weightMode", "plates");
    expect(summary()).toContain("Total 100 kg = 80 kg of plates + 20 kg of bar");
    expect(posted().weightMode).toBe("plates");
    expect(host.textContent).toContain("Weight of the plates");
    type("weightValue", "100");
    expect(summary()).toContain("Total 120 kg = 100 kg of plates + 20 kg of bar");
  });

  it("does not change the typed number when the mode changes: the person decides, the total is on screen", () => {
    show("en", setForm("kg"));
    type("weightValue", "100");
    choose("weightMode", "plates");
    expect(host.querySelector<HTMLInputElement>('input[name="weightValue"]')!.value).toBe("100");
    expect(summary()).toContain("Total 120 kg");
    choose("weightMode", "total");
    expect(summary()).toContain("Total 100 kg");
  });

  it("in pounds uses the nominal bar: 90 lb of plates is 135 lb with the 45 lb bar", () => {
    show("en", setForm("lb"));
    type("weightValue", "90");
    choose("weightMode", "plates");
    expect(summary()).toContain("Total 135 lb = 90 lb of plates + 45 lb of bar");
    choose("barId", ids.women);
    expect(summary()).toContain("Total 125 lb = 90 lb of plates + 35 lb of bar");
  });

  it("follows the unit of the form, not the unit of the profile", () => {
    show("en", setForm("kg"));
    type("weightValue", "90");
    const unit = host.querySelector<HTMLSelectElement>('select[name="weightUnit"]')!;
    act(() => {
      unit.value = "lb";
      unit.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(host.textContent).toContain("Olympic bar 45\u00a0lb");
    expect(summary()).toContain("Total 90 lb = 45 lb of plates + 45 lb of bar");
    expect(posted().weightUnit).toBe("lb");
  });

  it("with no bar the total is the number and the mode changes nothing", () => {
    show("es", setForm("kg"));
    choose("barId", "");
    type("weightValue", "24");
    expect(summary()).toContain("Total 24 kg, sin barra");
    choose("weightMode", "plates");
    expect(summary()).toContain("Total 24 kg, sin barra");
    expect(posted().barId).toBe("");
  });

  it("says in words with an icon when the total is lighter than the bar, and never offers a total", () => {
    show("en", setForm("kg"));
    type("weightValue", "15");
    expect(summary()).toContain("The total weight cannot be lower than the weight of the bar");
    expect(summary()).not.toContain("Total 15");
    expect(host.querySelector(".bg-tint[aria-live] svg")).not.toBeNull();
    expect(host.querySelector('input[name="weightValue"]')!.getAttribute("aria-invalid")).toBe("true");
    choose("weightMode", "plates");
    expect(summary()).toContain("Total 35 kg = 15 kg of plates + 20 kg of bar");
  });

  it("asks for the weight when there is none, and says a number is too high", () => {
    show("en", setForm("kg"));
    expect(summary()).toContain("Type the weight to see the total");
    type("weightValue", "1990");
    choose("weightMode", "plates");
    expect(summary()).toContain("This weight is too high");
  });

  it("selects exactly one radio per group and keeps the bar of the exercise when it changes", () => {
    show("en", setForm("kg"));
    expect(radios("barId").filter((radio) => radio.checked).map((radio) => radio.value)).toEqual([ids.olympic]);
    const select = host.querySelector<HTMLSelectElement>('select[name="exerciseId"]')!;
    act(() => {
      select.value = ids.squat;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(radios("barId").filter((radio) => radio.checked).map((radio) => radio.value)).toEqual([""]);
    expect(radios("weightMode").filter((radio) => radio.checked).map((radio) => radio.value)).toEqual(["total"]);
  });

  it("falls back to no bar when the starting bar is not in the list, so a radio is always chosen", () => {
    show("en", setForm("kg", { exercises: [{ ...exercises[0]!, defaultBarId: "00000000-0000-4000-8000-0000000000ee" }] }));
    expect(radios("barId").filter((radio) => radio.checked).map((radio) => radio.value)).toEqual([""]);
  });

  it("a bodyweight line allows an empty weight without a complaint", () => {
    show(
      "en",
      setForm("kg", {
        exercises: [],
        line: { id: ids.bench, exerciseId: ids.bench, name: "Bench press", measure: "reps", suggestedReps: 8, suggestedWeight: null, weightOptional: true, barId: "" },
      }),
    );
    expect(summary()).toBe("");
  });

  it("starts a prescribed line on the total with its suggested weight, never on plates only", () => {
    show(
      "es",
      setForm("kg", {
        exercises: [],
        line: { id: ids.bench, exerciseId: ids.bench, name: "Bench press", measure: "reps", suggestedReps: 5, suggestedWeight: 100, weightOptional: false, barId: ids.olympic },
      }),
    );
    expect(posted()).toMatchObject({ weightMode: "total", barId: ids.olympic, weightValue: "100" });
    expect(summary()).toContain("Total 100 kg = 80 kg de discos + 20 kg de barra");
  });
});

describe("the suggested weight of a prescribed line is a total", () => {
  const prescribed = (suggestedWeight: number, unit: "kg" | "lb" = "kg") =>
    setForm(unit, {
      exercises: [],
      line: { id: ids.bench, exerciseId: ids.bench, name: "Bench press", measure: "reps", suggestedReps: 5, suggestedWeight, weightOptional: false, barId: ids.olympic },
    });
  const field = () => host.querySelector<HTMLInputElement>('input[name="weightValue"]')!.value;

  it("converts to plates when the mode changes and the field was not edited, and back to the total", () => {
    show("en", prescribed(100));
    choose("weightMode", "plates");
    expect(field()).toBe("80");
    expect(summary()).toContain("Total 100 kg = 80 kg of plates + 20 kg of bar");
    expect(posted()).toMatchObject({ weightMode: "plates", weightValue: "80" });
    choose("weightMode", "total");
    expect(field()).toBe("100");
    expect(summary()).toContain("Total 100 kg");
  });

  it("follows a change of bar while it is still the suggestion", () => {
    show("en", prescribed(100));
    choose("weightMode", "plates");
    choose("barId", ids.women);
    expect(field()).toBe("85");
    choose("barId", "");
    expect(field()).toBe("100");
  });

  it("converts in pounds with the nominal bar: 135 lb is 90 lb of plates", () => {
    show("en", prescribed(135, "lb"));
    choose("weightMode", "plates");
    expect(field()).toBe("90");
    expect(summary()).toContain("Total 135 lb = 90 lb of plates + 45 lb of bar");
  });

  it("never goes below zero, and then asks for plates in words", () => {
    show("en", prescribed(15));
    choose("weightMode", "plates");
    expect(field()).toBe("0");
    expect(summary()).toContain("For the bare bar, choose Total on the bar");
  });

  it("keeps a number the person typed, even if it equals the suggestion", () => {
    show("en", prescribed(100));
    type("weightValue", "90");
    type("weightValue", "100");
    choose("weightMode", "plates");
    expect(field()).toBe("100");
    expect(summary()).toContain("Total 120 kg = 100 kg of plates + 20 kg of bar");
    choose("barId", ids.women);
    expect(field()).toBe("100");
    expect(summary()).toContain("Total 115 kg");
  });

  it("keeps a typed number on a free set too", () => {
    show("en", setForm("kg"));
    type("weightValue", "60");
    choose("weightMode", "plates");
    expect(field()).toBe("60");
  });
});

describe("plates only with no plates", () => {
  it("says in words what to do, in Spanish and English, for zero and for a speck of plates", () => {
    show("es", setForm("kg"));
    choose("weightMode", "plates");
    type("weightValue", "0");
    expect(summary()).toContain("Para la barra sola, elige Total en la barra");
    type("weightValue", "0.0001");
    expect(summary()).toContain("Para la barra sola, elige Total en la barra");
    expect(host.querySelector('input[name="weightValue"]')!.getAttribute("aria-invalid")).toBe("true");
    choose("barId", "");
    expect(summary()).not.toContain("Para la barra sola");
  });
});

describe("the wiring for assistive technology", () => {
  it("links the bar group to its help and has a single live region for the total and the plates per side", () => {
    show("en", setForm("kg"));
    const group = host.querySelectorAll("fieldset")[1]!;
    const helpId = group.getAttribute("aria-describedby")!;
    expect(host.querySelector(`#${CSS.escape(helpId)}`)?.textContent).toContain("Choose no bar");
    type("weightValue", "100");
    expect(summary()).toContain("Plates per side: 40 kg");
    const regions = [...host.querySelectorAll("[aria-live]")];
    // The summary and the status of the server answer: the per side line does not live in the second one
    expect(regions.filter((region) => region.textContent?.includes("Plates per side"))).toHaveLength(1);
  });

  it("marks the total of a max invalid when it is lighter than the bar", () => {
    show("en", createElement(MaxForms, { exercises, bars, unit: "kg", today: "2026-11-04" }));
    type("weightValue", "15");
    expect(host.querySelector("form input[name=weightValue]")!.getAttribute("aria-invalid")).toBe("true");
    type("weightValue", "100");
    expect(host.querySelector("form input[name=weightValue]")!.getAttribute("aria-invalid")).toBeNull();
  });
});

describe("the max form with the bar selector", () => {
  const maxForms = (unit: "kg" | "lb" = "kg") => createElement(MaxForms, { exercises, bars, unit, today: "2026-11-04" });
  const firstForm = () => host.querySelector("form")!;

  it("uses the same selector, label and summary, and posts the mode with the bar", () => {
    show("es", maxForms());
    expect(firstForm().querySelectorAll('input[type="radio"]')).toHaveLength(2 + 4);
    expect(firstForm().textContent).toContain("Total en la barra");
    type("weightValue", "100");
    expect(summary()).toContain("Total 100 kg = 80 kg de discos + 20 kg de barra");
    choose("weightMode", "plates");
    expect(firstForm().textContent).toContain("Peso de los discos");
    expect(summary()).toContain("Total 120 kg = 100 kg de discos + 20 kg de barra");
    expect(posted()).toEqual({ weightMode: "plates", barId: ids.olympic, weightValue: "100", weightUnit: "kg" });
  });

  it("shows the pounds of the bars in the unit of the person", () => {
    show("en", maxForms("lb"));
    expect(firstForm().textContent).toContain("Olympic bar 45\u00a0lb");
    expect(firstForm().textContent).toContain("Women's olympic bar 35\u00a0lb");
    type("weightValue", "225");
    expect(summary()).toContain("Total 225 lb = 180 lb of plates + 45 lb of bar");
  });

  it("does not show the selector in the estimate form, which has no bar", () => {
    show("en", maxForms());
    const estimate = host.querySelectorAll("form")[1]!;
    expect(estimate.querySelectorAll('input[type="radio"]')).toHaveLength(0);
  });
});

describe("the save button of the set form (issue 215)", () => {
  for (const locale of ["es", "en"] as const) {
    const submit = (html: string) => html.match(/<button[^>]*type="submit"[^>]*>/)?.[0] ?? "";

    it(`is filled by default and outlined when nested, same size and text (${locale})`, () => {
      const filled = submit(renderToString(wrap(locale, setForm("kg"))));
      const outlined = submit(renderToString(wrap(locale, setForm("kg", { nested: true }))));
      expect(filled).toContain("bg-primary");
      expect(filled).not.toContain("border-royal");
      expect(outlined).toContain("border-royal");
      expect(outlined).not.toContain("bg-primary");
      for (const button of [filled, outlined]) {
        expect(button).toContain("min-h-11");
        expect(button).toContain("h-14");
        expect(button).toContain("text-lg");
      }
    });

    it(`keeps the same fields and text in both variants (${locale})`, () => {
      const strip = (html: string) => html.replace(/class="[^"]*"/g, "").replace(/(?:id|for|aria-describedby)="[^"]*"/g, "");
      const plain = renderToString(wrap(locale, setForm("kg")));
      const nested = renderToString(wrap(locale, setForm("kg", { nested: true })));
      expect(strip(nested)).toBe(strip(plain));
    });
  }
});

describe("the set form with the last logged weight (issue 313)", () => {
  type Line = NonNullable<Parameters<typeof SetForm>[0]["line"]>;
  const found = { status: "found", weight: 100, otherUnitWeight: 220.5, barIncluded: true, day: "1 nov 2026", prefill: true } as const;
  const planned = (overrides: Partial<Line> = {}): Line => ({
    id: ids.mine,
    exerciseId: ids.bench,
    name: "Bench press",
    measure: "reps",
    suggestedReps: 8,
    suggestedWeight: null,
    weightOptional: true,
    barId: ids.olympic,
    lastWeight: found,
    ...overrides,
  });
  const field = () => host.querySelector<HTMLInputElement>('input[name="weightValue"]')!;
  const form = (line: Line, locale: "en" | "es" = "en") => show(locale, setForm("kg", { line }));
  const description = () => field().getAttribute("aria-describedby")!.split(" ").map((part) => document.getElementById(part)?.textContent ?? "").join(" ");

  for (const [locale, reference, hint] of [
    ["en", "Last logged weight: 100 kg with the bar included, on 1 nov 2026", "The form starts with that weight"],
    ["es", "Último peso registrado: 100 kg con la barra incluida, el 1 nov 2026", "El formulario empieza con ese peso"],
  ] as const) {
    it(`starts a line with no prescribed weight from the last one, says so and sends nothing (${locale})`, () => {
      form(planned(), locale);
      expect(field().value).toBe("100");
      expect(host.textContent).toContain(reference);
      expect(host.textContent).toContain(hint);
      expect(description()).toContain(reference);
      expect(mocks.addSet).not.toHaveBeenCalled();
    });
  }

  it("keeps the prescribed weight and shows the last one only as a reference", () => {
    form(planned({ suggestedWeight: 112.5, weightOptional: false }));
    expect(field().value).toBe("112.5");
    expect(host.textContent).toContain("Last logged weight: 100 kg");
    expect(host.textContent).not.toContain("The form starts with that weight");
  });

  it("converts the last total to plates and back while it was not edited, and keeps a typed number", () => {
    form(planned());
    choose("weightMode", "plates");
    expect(field().value).toBe("80");
    choose("weightMode", "total");
    expect(field().value).toBe("100");
    type("weightValue", "60");
    choose("weightMode", "plates");
    expect(field().value).toBe("60");
  });

  // The page is refreshed after a set is saved or removed, on this line or on another one with the same exercise
  const bar = () => radios("barId").find((radio) => radio.checked)!.value;
  const hint = () => host.textContent!.includes("The form starts with that weight");

  it("follows a new last weight and its bar while nothing was touched, in the field, the text and the next mode", () => {
    form(planned());
    form(planned({ barId: ids.women, lastWeight: { ...found, weight: 60 } }));
    expect(field().value).toBe("60");
    expect(bar()).toBe(ids.women);
    expect(host.textContent).toContain("Last logged weight: 60 kg");
    expect(hint()).toBe(true);
    choose("weightMode", "plates");
    expect(field().value).toBe("45");
  });

  it("fills an empty form when there was no history and then there is one", () => {
    form(planned({ lastWeight: undefined, barId: "" }));
    expect(field().value).toBe("");
    form(planned());
    expect(field().value).toBe("100");
    expect(bar()).toBe(ids.olympic);
    expect(hint()).toBe(true);
  });

  it("goes back to empty and to the usual bar when the last weight disappears, or cannot be read", () => {
    for (const lastWeight of [undefined, { status: "unavailable" } as const]) {
      form(planned());
      expect(field().value).toBe("100");
      form(planned({ lastWeight, barId: "" }));
      expect(field().value).toBe("");
      expect(bar()).toBe("");
      expect(hint()).toBe(false);
    }
  });

  for (const [name, touch, expected] of [
    ["a typed number", () => type("weightValue", "140"), "140"],
    ["a cleared field", () => type("weightValue", ""), ""],
    ["a chosen bar", () => choose("barId", ids.women), "100"],
    ["a chosen mode", () => choose("weightMode", "plates"), "80"],
    [
      "a chosen unit",
      () => {
        const select = host.querySelector<HTMLSelectElement>('select[name="weightUnit"]')!;
        act(() => {
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "lb");
          select.dispatchEvent(new Event("change", { bubbles: true }));
        });
      },
      // 100 kg, converted once when the unit is chosen (issue 338)
      "220.5",
    ],
  ] as const) {
    it(`never overwrites ${name} with a new, found or removed last weight, and drops the claim that the form starts with it`, () => {
      for (const first of [planned(), planned({ lastWeight: undefined, barId: "" })]) {
        if (first.lastWeight === undefined && name !== "a typed number") continue;
        form(first);
        touch();
        const chosenBar = bar();
        expect(hint()).toBe(false);
        for (const next of [planned({ barId: ids.mine, lastWeight: { ...found, weight: 60 } }), planned({ lastWeight: undefined, barId: "" })]) {
          form(next);
          expect(field().value).toBe(expected);
          expect(bar()).toBe(chosenBar);
          expect(hint()).toBe(false);
        }
        act(() => root.unmount());
        root = createRoot(host);
      }
    });
  }

  it("keeps a bodyweight line empty, with the last weight only as a reference, also after a refresh", () => {
    const bodyweight = (weight: number) => planned({ barId: "", lastWeight: { ...found, weight, barIncluded: false, prefill: false } });
    for (const weight of [10, 12.5]) {
      form(bodyweight(weight));
      expect(field().value).toBe("");
      expect(bar()).toBe("");
      expect(host.textContent).toContain(`Last logged weight: ${weight} kg`);
      expect(hint()).toBe(false);
    }
    choose("weightMode", "plates");
    expect(field().value).toBe("");
  });

  it("stays empty with no history and says nothing about it", () => {
    form(planned({ lastWeight: undefined }));
    expect(field().value).toBe("");
    expect(host.textContent).not.toContain("Last logged weight");
    expect(host.textContent).not.toContain("could not read");
  });

  for (const [locale, text] of [
    ["en", "We could not read your last logged weight"],
    ["es", "No pudimos leer tu último peso registrado"],
  ] as const) {
    it(`says a failed read in words and leaves the field empty (${locale})`, () => {
      form(planned({ lastWeight: { status: "unavailable" } }), locale);
      expect(field().value).toBe("");
      expect(description()).toContain(text);
    });
  }
});
