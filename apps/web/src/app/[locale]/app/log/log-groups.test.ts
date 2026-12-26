import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../../messages/en.json";
import es from "../../../../../messages/es.json";

// The open workout with groups of exercises done back to back (issue 146): the group is read from the program, its exercises are drawn under
// one frame ("Superset A, 3 rounds, rest 90 s"), and the sets are logged BY ROUNDS: a round is one set of each exercise in order. The sets are
// the same rows as ever, a round is only a way of reading them. Prescribed and performed stay in their own places, no set is hidden.

type Result = { data?: unknown; error?: unknown };

const mocks = vi.hoisted(() => ({
  locale: "en" as "es" | "en",
  getUser: vi.fn(),
  redirect: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  results: new Map<string, Result[]>(),
  forms: [] as { line: { id: string; exerciseId: string } }[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    from: (table: string) => {
      const result = mocks.results.get(table)?.shift() ?? { data: [] };
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "lte", "gt", "in", "not", "is", "order", "limit", "maybeSingle"]) builder[method] = () => builder;
      builder.then = (resolve: (value: unknown) => unknown) => resolve({ error: null, ...result });
      return builder;
    },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, Link: "a" }));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const messages = { es: (await import("../../../../../messages/es.json")).default, en: (await import("../../../../../messages/en.json")).default };
  return { getTranslations: async (namespace: string) => createTranslator({ locale: mocks.locale, messages: messages[mocks.locale] as never, namespace: namespace as never }) };
});
// The form is drawn as a marker with the line it answers, so the test can see which exercise offers the next set
vi.mock("@/components/set-form", () => ({
  SetForm: ({ line, nested }: { line?: { id: string; exerciseId: string }; nested?: boolean }) => {
    if (line) mocks.forms.push({ line });
    return line ? createElement("span", { "data-form": line.id, "data-nested": String(Boolean(nested)) }) : createElement("span", { "data-free": "", "data-nested": String(Boolean(nested)) });
  },
}));
vi.mock("@/app/actions/workouts", () => ({ deleteSetAction: () => undefined, finishWorkoutAction: () => undefined, discardWorkoutAction: () => undefined, startWorkoutAction: () => undefined }));

import WorkoutPage from "./[id]/page";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [user, log, workout, section] = [id(1), id(2), id(3), id(4)];
const [lSquat, lRow, lPush, lCurl, lPress] = [id(20), id(21), id(22), id(23), id(24)];
const [xSquat, xRow, xPush, xCurl, xPress] = [id(30), id(31), id(32), id(33), id(34)];

const line = (overrides: Record<string, unknown>) => ({
  position: 1,
  sets: 3,
  reps_min: 10,
  reps_max: 10,
  measure: "reps",
  per_side: false,
  load_rule: "total",
  load_type: "bodyweight",
  percent_1rm: null,
  fixed_kg: null,
  target_rpe: null,
  rest_seconds: null,
  tempo: null,
  notes: null,
  group_label: null,
  group_position: null,
  group_rounds: null,
  group_rest_seconds: null,
  ...overrides,
});
const inGroup = (label: string, position: number, rounds = 3, rest: number | null = 90) => ({ group_label: label, group_position: position, group_rounds: rounds, group_rest_seconds: rest });

const planOf = (lines: Record<string, unknown>[]) => ({
  id: workout,
  weekday: 1,
  title: "Upper",
  kind: "gym",
  workout_sections: [{ id: section, position: 1, label: "Accessories", kind: "strength", duration_minutes: null, workout_exercises: lines }],
});
const groupedPlan = planOf([
  line({ id: lSquat, exercise_id: xSquat, position: 1, sets: 4, reps_min: 5, reps_max: 5 }),
  line({ id: lRow, exercise_id: xRow, position: 2, ...inGroup("A", 1) }),
  line({ id: lPush, exercise_id: xPush, position: 3, ...inGroup("A", 2) }),
  line({ id: lCurl, exercise_id: xCurl, position: 4, ...inGroup("B", 1, 2, 60) }),
  line({ id: lPress, exercise_id: xPress, position: 5, ...inGroup("B", 2, 2, 60) }),
]);

const exercise = (exerciseId: string, name: string) => ({ id: exerciseId, slug: name.toLowerCase().replace(/ /g, "-"), category: "strength", default_bar_id: null, exercise_translations: [{ locale: "en", name }, { locale: "es", name }] });
let setCounter = 0;
const set = (n: number, lineId: string, exerciseId: string) => ({
  id: id(1000 + setCounter++),
  exercise_id: exerciseId,
  workout_exercise_id: lineId,
  planned_line_id: lineId,
  measure: "reps",
  set_number: n,
  reps: 10,
  load_kg: null,
  bar_kg: null,
  entered_value: null,
  entered_unit: null,
  rpe: null,
  load_rule: "total",
  per_side: false,
});

function arrange(plan: unknown, sets: unknown[] = []) {
  mocks.results.set("workout_logs", [{ data: { id: log, workout_id: workout, performed_on: "2026-11-04", started_at: "2026-11-04T10:00:00Z", ended_at: null } }]);
  mocks.results.set("set_logs", [{ data: sets }]);
  mocks.results.set("exercises", [{ data: [exercise(xSquat, "Squat"), exercise(xRow, "Dumbbell row"), exercise(xPush, "Push-up"), exercise(xCurl, "Cable curl"), exercise(xPress, "Pike press")] }]);
  mocks.results.set("bars", [{ data: [] }]);
  mocks.results.set("profiles", [{ data: { display_name: null, locale: "en", weight_unit: "kg", distance_unit: "km", timezone: "UTC" } }]);
  mocks.results.set("workouts", [{ data: plan }]);
  mocks.results.set("one_rep_maxes", [{ data: [] }]);
}

// The four sets of the plain line that comes before the groups: with them done, the next set is the one of group A
const squatDone = () => [1, 2, 3, 4].map((n) => set(n, lSquat, xSquat));

const draw = async (locale: "es" | "en" = "en") => {
  mocks.locale = locale;
  mocks.forms.length = 0;
  const element = (await WorkoutPage({ params: Promise.resolve({ locale, id: log }), searchParams: Promise.resolve({}) })) as ReactElement;
  return renderToString(createElement(NextIntlClientProvider, { locale, messages: locale === "es" ? es : en, timeZone: "UTC", onError: (error: Error) => { throw error; }, children: element }));
};
const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

beforeEach(() => {
  mocks.results.clear();
  mocks.forms.length = 0;
  setCounter = 0;
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } } });
  mocks.redirect.mockReset();
  mocks.notFound.mockClear();
});

describe("the open workout with groups", () => {
  it("draws a group as one frame with its name, letter, rounds and rest, and the plain line outside it", async () => {
    arrange(groupedPlan);
    const html = await draw();
    const text = plain(html);
    expect(text).toContain("Superset A, 3 rounds, rest 90 s");
    expect(text).toContain("Superset B, 2 rounds, rest 60 s");
    expect(html.match(/aria-label="Superset A, 3 rounds, rest 90 s"/g)).toHaveLength(1);
    expect(html.indexOf("Squat")).toBeLessThan(html.indexOf('aria-label="Superset A'));
  });

  it.each([["en", "bodyweight", "per dumbbell"], ["es", "peso corporal", "por mancuerna"]] as const)("reads a set with no weight inside a round without bodyweight on an externally loaded exercise (issue 315, %s)", async (locale, word, rule) => {
    arrange(planOf([line({ id: lRow, exercise_id: xRow, position: 1, load_rule: "per_dumbbell", ...inGroup("A", 1) }), line({ id: lPush, exercise_id: xPush, position: 2, ...inGroup("A", 2) })]), [set(1, lRow, xRow), set(1, lPush, xPush)]);
    mocks.results.set("exercises", [{ data: [{ ...exercise(xRow, "Dumbbell row"), equipment: "dumbbell" }, { ...exercise(xPush, "Push-up"), equipment: "bodyweight" }] }]);
    const text = plain(await draw(locale));
    // The prescription of the row keeps how the load is read
    expect(text).toContain(`· ${rule}`);
    const first = text.split(locale === "es" ? "Ronda 1" : "Round 1")[1]!.split(locale === "es" ? "Ronda 2" : "Round 2")[0]!;
    const [row, push] = [first.slice(0, first.indexOf("Push-up")), first.slice(first.indexOf("Push-up"))];
    expect(row).toMatch(/1 ?\. 10 reps/);
    expect(row).not.toContain(word);
    expect(push).toContain(`10 × ${word}`);
  });

  it("lists what is prescribed once, with the numbers, apart from the rounds that hold what was performed", async () => {
    arrange(groupedPlan);
    const html = await draw();
    const frame = html.slice(html.indexOf('aria-label="Superset A'), html.indexOf('aria-label="Superset B'));
    expect(frame.indexOf("Prescribed")).toBeLessThan(frame.indexOf("Performed"));
    expect(frame.match(/<dd/g)).toHaveLength(2);
    expect(frame.indexOf("Dumbbell row")).toBeLessThan(frame.indexOf("Push-up"));
    expect(plain(frame)).toContain("A1");
    expect(plain(frame)).toContain("A2");
  });

  it("walks the group by rounds: 3 rounds for the biserie A, each with both exercises in order, and the rest after each", async () => {
    arrange(groupedPlan);
    const html = await draw();
    const frame = html.slice(html.indexOf('aria-label="Superset A'), html.indexOf('aria-label="Superset B'));
    const rounds = [...frame.matchAll(/<p class="text-sm font-semibold">(Round \d+)<\/p>/g)].map((match) => match[1]);
    expect(rounds).toEqual(["Round 1", "Round 2", "Round 3"]);
    const first = frame.slice(frame.indexOf("Round 1"), frame.indexOf("Round 2"));
    expect(first.indexOf("Dumbbell row")).toBeLessThan(first.indexOf("Push-up"));
    expect(plain(frame).match(/Then rest 90 s/g)).toHaveLength(3);
  });

  it("shows the next set of each exercise at once, with no link to open, and one filled button on the first exercise of the first round", async () => {
    arrange(groupedPlan, squatDone());
    const html = await draw();
    const frame = html.slice(html.indexOf('aria-label="Superset A'), html.indexOf('aria-label="Superset B'));
    expect(frame).not.toContain("<details");
    expect(frame).not.toContain("<summary");
    expect(frame.match(/data-form=/g)).toHaveLength(2);
    expect(frame).toContain(`data-form="${lRow}" data-nested="false"`);
    expect(frame).toContain(`data-form="${lPush}" data-nested="true"`);
    expect(frame).toContain('role="group" aria-label="Next set of Dumbbell row"');
  });

  it("moves the form on after a set: with A1 done in round 1 the current set is A2", async () => {
    arrange(groupedPlan, [...squatDone(), set(1, lRow, xRow)]);
    const html = await draw();
    const frame = html.slice(html.indexOf('aria-label="Superset A'), html.indexOf('aria-label="Superset B'));
    const first = frame.slice(frame.indexOf("Round 1"), frame.indexOf("Round 2"));
    expect(plain(first)).toMatch(/1 ?. 10 ×/);
    expect(first).not.toContain(`data-form="${lRow}"`);
    expect(first).toContain(`data-form="${lPush}" data-nested="false"`);
    // The next set of the first exercise is in round 2, outlined
    const second = frame.slice(frame.indexOf("Round 2"), frame.indexOf("Round 3"));
    expect(second).toContain(`data-form="${lRow}" data-nested="true"`);
  });

  it("shows a performed set in its round with its delete control, named with the exercise and the number", async () => {
    arrange(groupedPlan, [set(1, lRow, xRow), set(1, lPush, xPush), set(2, lRow, xRow)]);
    const html = await draw();
    expect(html.match(/<button type="submit"[^>]*aria-label="Delete set 1 of Dumbbell row"/g) ?? html.match(/aria-label="[^"]*Dumbbell row"/g)).not.toBeNull();
    const frame = html.slice(html.indexOf('aria-label="Superset A'), html.indexOf('aria-label="Superset B'));
    // Three performed sets, three delete controls inside this group
    expect(frame.match(/name="setId"/g)).toHaveLength(3);
    // Round 1 is complete: no form for it
    const first = frame.slice(frame.indexOf("Round 1"), frame.indexOf("Round 2"));
    expect(first).not.toContain("data-form");
  });

  it("never hides a set beyond the rounds of the plan: it shows as an extra round", async () => {
    arrange(groupedPlan, [set(1, lRow, xRow), set(2, lRow, xRow), set(3, lRow, xRow), set(4, lRow, xRow)]);
    const html = await draw();
    const frame = html.slice(html.indexOf('aria-label="Superset A'), html.indexOf('aria-label="Superset B'));
    expect(plain(frame)).toContain("Extra round 4");
    expect(frame.match(/name="setId"/g)).toHaveLength(4);
    // The extra round has no rest after it
    expect(plain(frame).match(/Then rest 90 s/g)).toHaveLength(3);
  });

  it("keeps a plain line exactly as before: its own card, a form, no round", async () => {
    arrange(groupedPlan, [set(1, lSquat, xSquat)]);
    const html = await draw();
    const before = html.slice(0, html.indexOf('aria-label="Superset A'));
    expect(before).toContain("Squat");
    expect(before).toContain(`data-form="${lSquat}"`);
    expect(before).not.toContain("Round 1");
  });

  it("draws a log with no groups as before: no frame, no round", async () => {
    arrange(planOf([line({ id: lSquat, exercise_id: xSquat }), line({ id: lRow, exercise_id: xRow, position: 2 })]));
    const html = await draw();
    expect(html).not.toContain("Superset");
    expect(html).not.toContain("Round 1");
    expect(plain(html)).toContain("Squat");
  });

  it("does not turn a line that lost its partner into a group", async () => {
    arrange(planOf([line({ id: lRow, exercise_id: xRow, ...inGroup("A", 1) }), line({ id: lSquat, exercise_id: xSquat, position: 2 })]));
    const html = await draw();
    expect(html).not.toContain("Superset");
    expect(plain(html)).toContain("Dumbbell row");
  });

  it("speaks Spanish", async () => {
    arrange(groupedPlan);
    const text = plain(await draw("es"));
    expect(text).toContain("Biserie A, 3 rondas, descanso 90 s");
    expect(text).toContain("Ronda 1");
    expect(text).toContain("Luego descanso 90 s");
  });

  it("says no rest for 0 and nothing for a rest that was not given", async () => {
    arrange(planOf([line({ id: lRow, exercise_id: xRow, ...inGroup("A", 1, 2, 0) }), line({ id: lPush, exercise_id: xPush, position: 2, ...inGroup("A", 2, 2, 0) })]));
    const zero = plain(await draw());
    expect(zero).toContain("Superset A, 2 rounds, no rest");
    expect(zero).toContain("Then no rest");
    arrange(planOf([line({ id: lRow, exercise_id: xRow, ...inGroup("A", 1, 2, null) }), line({ id: lPush, exercise_id: xPush, position: 2, ...inGroup("A", 2, 2, null) })]));
    const none = plain(await draw());
    expect(none).toContain("Superset A, 2 rounds ");
    expect(none).not.toContain("Then rest");
    expect(none).not.toContain("Then no rest");
  });

  it("gives every control a 44 px target and puts no inline style", async () => {
    arrange(groupedPlan, [set(1, lRow, xRow)]);
    const html = await draw();
    const frame = html.slice(html.indexOf('aria-label="Superset A'), html.indexOf('aria-label="Superset B'));
    for (const control of frame.matchAll(/<(button|summary)\b[^>]*>/g)) expect(control[0], control[0]).toMatch(/min-h-11/);
    expect(html).not.toMatch(/\sstyle=/);
  });

  it("treats a free text line inside a group as an instruction: no form, never next or pending, and the round counts without it", async () => {
    const mixed = planOf([
      line({ id: lRow, exercise_id: xRow, position: 1, ...inGroup("A", 1, 2, 60) }),
      line({ id: lCurl, exercise_id: xCurl, position: 2, sets: null, reps_min: null, reps_max: null, prescription_text: "2 min easy bike", ...inGroup("A", 2, 2, 60) }),
      line({ id: lPush, exercise_id: xPush, position: 3, ...inGroup("A", 3, 2, 60) }),
    ]);
    arrange(mixed, [set(1, lRow, xRow), set(1, lPush, xPush)]);
    const html = await draw();
    const frame = html.slice(html.indexOf('aria-label="Triset A'));
    const first = frame.slice(frame.indexOf("Round 1"), frame.indexOf("Round 2"));
    // The instruction is shown as text in its place, and offers no form
    expect(plain(first)).toContain("2 min easy bike");
    expect(first).not.toContain(`data-form="${lCurl}"`);
    expect(first).not.toContain("Not yet");
    // Round 1 has its two sets, so nothing is waiting in it
    expect(first).not.toContain("data-form");
    expect(plain(first)).not.toContain("Next");
    // Round 2 offers the two exercises with sets, and the instruction again, with no form
    const second = frame.slice(frame.indexOf("Round 2"));
    expect(second).toContain(`data-form="${lRow}"`);
    expect(second).toContain(`data-form="${lPush}"`);
    expect(second).not.toContain(`data-form="${lCurl}"`);
    expect(plain(second)).toContain("2 min easy bike");
    expect(plain(second).match(/Not yet/g) ?? []).toHaveLength(0);
  });

  it("never leaves a group of only free text lines waiting: no form, no Next, no Not yet", async () => {
    arrange(planOf([line({ id: lRow, exercise_id: xRow, sets: null, reps_min: null, reps_max: null, prescription_text: "2 min", ...inGroup("A", 1, 2, 30) }), line({ id: lPush, exercise_id: xPush, position: 2, sets: null, reps_min: null, reps_max: null, prescription_text: "1 min", ...inGroup("A", 2, 2, 30) })]));
    const html = await draw();
    expect(html).not.toContain("data-form");
    const text = plain(html);
    expect(text).not.toContain("Not yet");
    expect(text).not.toMatch(/\bNext\b/);
    expect(text).toContain("Round 2");
  });

  it("keeps the headings in order: no heading of a skipped level inside a group, and 14 px minimum text", async () => {
    arrange(groupedPlan, [set(1, lRow, xRow)]);
    const html = await draw();
    const frame = html.slice(html.indexOf('aria-label="Superset A'), html.indexOf('aria-label="Superset B'));
    expect(frame).not.toMatch(/<h[1-6]\b/);
    expect(frame).not.toMatch(/\btext-xs\b/);
    expect(frame).not.toContain("text-neutral-600");
    expect(frame).toContain("text-muted");
    expect(frame).toMatch(/aria-labelledby="performed-/);
  });

  it("keeps the group in a free text line too, and a hostile name as text", async () => {
    arrange(planOf([line({ id: lRow, exercise_id: xRow, sets: null, reps_min: null, reps_max: null, prescription_text: "<img src=x onerror=alert(1)>", ...inGroup("A", 1, 2, 30) }), line({ id: lPush, exercise_id: xPush, position: 2, sets: null, reps_min: null, reps_max: null, prescription_text: "1 min", ...inGroup("A", 2, 2, 30) })]));
    const html = await draw();
    expect(plain(html)).toContain("Superset A, 2 rounds, rest 30 s");
    expect(html).not.toContain("<img src=x");
  });
});

describe("the delete control of a set asks first, at the three places that draw a set", () => {
  /** Each form that removes a set, with the hidden fields it posts, in the order of the page */
  const removeForms = (html: string) =>
    [...html.matchAll(/<form\b[^>]*>((?:\s*<input[^>]*\/?>)+)/g)]
      .map((match) => Object.fromEntries([...match[1]!.matchAll(/name="(\w+)" value="([^"]*)"/g)].map((pair) => [pair[1]!, pair[2]!])))
      .filter((fields) => "setId" in fields);

  it("gives each set of a round, of a plain line and of a free workout its own form, with its own set id and the id of the log", async () => {
    // Sites 1 and 2: a round of a group (Dumbbell row, Push-up) and a plain line (Squat)
    const inRound = [set(1, lRow, xRow), set(1, lPush, xPush)];
    const inPlain = [set(1, lSquat, xSquat), set(2, lSquat, xSquat)];
    arrange(groupedPlan, [...inRound, ...inPlain]);
    const planned = await draw();
    const forms = removeForms(planned);
    expect(forms.map((fields) => fields.setId).sort()).toEqual([...inRound, ...inPlain].map((row) => row.id).sort());
    expect(new Set(forms.map((fields) => fields.setId)).size).toBe(4);
    for (const fields of forms) expect(fields.workoutLogId).toBe(log);
    // Site 3: a workout with no plan lists the sets by exercise
    const free = [set(1, "", xSquat), set(2, "", xSquat), set(1, "", xRow)].map((row) => ({ ...row, workout_exercise_id: null, planned_line_id: null }));
    arrange(null, free);
    const freeForms = removeForms(await draw());
    expect(freeForms.map((fields) => fields.setId).sort()).toEqual(free.map((row) => row.id).sort());
    for (const fields of freeForms) expect(fields.workoutLogId).toBe(log);
  });

  it("opens a question first at every site: the form comes after the summary, inside the details, and nothing is open", async () => {
    arrange(groupedPlan, [set(1, lRow, xRow), set(1, lSquat, xSquat)]);
    const planned = await draw();
    arrange(null, [{ ...set(1, "", xSquat), workout_exercise_id: null, planned_line_id: null }]);
    const free = await draw();
    for (const html of [planned, free]) {
      const details = [...html.matchAll(/<details class="group flex[\s\S]*?<\/details>/g)].map((match) => match[0]);
      expect(details.length).toBeGreaterThan(0);
      for (const block of details) {
        expect(block).not.toMatch(/^<details[^>]* open/);
        expect(block.indexOf("</summary>")).toBeLessThan(block.indexOf("<form"));
        expect(block.match(/<form\b/g)).toHaveLength(1);
      }
    }
  });

  it("says the real words in English and in Spanish, with the name of the exercise and that it cannot be undone", async () => {
    arrange(groupedPlan, [set(1, lRow, xRow)]);
    const english = plain(await draw());
    expect(english).toContain("Remove set 1 of Dumbbell row? It cannot be undone.");
    expect(english).toContain("Yes, remove");
    arrange(groupedPlan, [set(1, lRow, xRow)]);
    const spanish = plain(await draw("es"));
    expect(spanish).toContain("¿Quitar la serie 1 de Dumbbell row? No se puede deshacer.");
    expect(spanish).toContain("Sí, quitar");
  });

  it("escapes an exercise name with quotes, angle brackets, an ampersand, an apostrophe and an emoji", async () => {
    arrange(groupedPlan, [set(1, lRow, xRow)]);
    const hostile = `Row "x" <b>&</b> it's 😀`;
    mocks.results.set("exercises", [{ data: [exercise(xSquat, "Squat"), exercise(xRow, hostile), exercise(xPush, "Push-up"), exercise(xCurl, "Cable curl"), exercise(xPress, "Pike press")] }]);
    const html = await draw();
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;b&gt;&amp;&lt;/b&gt;");
    expect(html).toContain("it&#x27;s 😀");
    expect(html).toContain("&quot;x&quot;");
  });
});

describe("the weight of each planned exercise is in view (issue 326)", () => {
  /** Whether a `details` is still open around that position of the page */
  const insideDetails = (html: string, at: number) => {
    const before = html.slice(0, at);
    return (before.match(/<details/g)?.length ?? 0) > (before.match(/<\/details>/g)?.length ?? 0);
  };
  const markerOf = (lineId: string) => `data-form="${lineId}"`;

  for (const [locale, words] of [
    ["en", { next: "Set 1", extra: "Extra set 4, only if you want it", outside: "Only for something that is not in your routine", open: "Add an exercise outside the routine" }],
    ["es", { next: "Serie 1", extra: "Serie extra 4, solo si quieres", outside: "Solo para algo que no está en tu rutina", open: "Añadir ejercicio fuera de la rutina" }],
  ] as const) {
    it(`shows the form of a plain line with no link to open, headed by the number of the next set (${locale})`, async () => {
      arrange(planOf([line({ id: lSquat, exercise_id: xSquat })]));
      const html = await draw(locale);
      expect(insideDetails(html, html.indexOf(markerOf(lSquat)))).toBe(false);
      expect(plain(html)).toContain(words.next);
      expect(html).toMatch(/role="group" aria-labelledby="next-set-/);
    });

    it(`says that a set beyond the plan is an extra one, and numbers it after the last stored one (${locale})`, async () => {
      // Set 1 was removed: the server gives the next one the largest number plus one
      arrange(planOf([line({ id: lSquat, exercise_id: xSquat, sets: 2 })]), [set(2, lSquat, xSquat), set(3, lSquat, xSquat)]);
      const html = await draw(locale);
      expect(plain(html)).toContain(words.extra);
      expect(insideDetails(html, html.indexOf(markerOf(lSquat)))).toBe(false);
    });

    it(`keeps the exercise outside the routine apart, folded behind its own button (${locale})`, async () => {
      arrange(planOf([line({ id: lSquat, exercise_id: xSquat })]));
      const html = await draw(locale);
      const section = html.slice(html.indexOf('<section aria-labelledby="free-title"'));
      expect(section).toMatch(/^<section[^>]*border-dashed/);
      expect(plain(section)).toContain(words.outside);
      expect(section).toMatch(new RegExp(`<summary[^>]*min-h-12[^>]*>${words.open}</summary>`));
      expect(section).not.toMatch(/<details[^>]*\bopen\b/);
      expect(insideDetails(html, html.indexOf("data-free"))).toBe(true);
    });
  }

  it("keeps the form of a free text line behind its link, it is an instruction more than a set to log", async () => {
    arrange(planOf([line({ id: lSquat, exercise_id: xSquat, sets: null, reps_min: null, reps_max: null, prescription_text: "10 min easy bike" })]));
    const html = await draw();
    expect(insideDetails(html, html.indexOf(markerOf(lSquat)))).toBe(true);
    expect(plain(html)).toContain("Add set: Squat");
    expect(html).not.toContain('role="group"');
  });

  it("leaves the free workout as it was: the form in view, with no disclosure around it", async () => {
    arrange(planOf([]));
    mocks.results.set("workout_logs", [{ data: { id: log, workout_id: null, performed_on: "2026-11-04", started_at: "2026-11-04T10:00:00Z", ended_at: null } }]);
    const html = await draw();
    expect(insideDetails(html, html.indexOf("data-free"))).toBe(false);
    expect(plain(html)).not.toContain("Only for something that is not in your routine");
  });
});

describe("one filled save button per screen (issue 215)", () => {
  const nestedOf = (html: string, marker: string) => html.match(new RegExp(`${marker}[^>]*data-nested="(true|false)"`))?.[1];
  const filled = (html: string) => [...html.matchAll(/data-nested="false"/g)].length;

  for (const locale of ["es", "en"] as const) {
    it(`keeps the current group line form and nests every other form (${locale})`, async () => {
      arrange(groupedPlan, squatDone());
      const html = await draw(locale);
      // The plain line is done, so the current line of the first group is filled. The next lines, the other group, the plain line and the free form are outlined
      expect(nestedOf(html, `data-form="${lRow}"`)).toBe("false");
      expect(nestedOf(html, `data-form="${lPush}"`)).toBe("true");
      expect(nestedOf(html, `data-form="${lSquat}"`)).toBe("true");
      expect(nestedOf(html, "data-free")).toBe("true");
      expect(filled(html)).toBe(1);
    });

    it(`fills the plain line that comes before the groups while it has sets left (${locale})`, async () => {
      arrange(groupedPlan);
      const html = await draw(locale);
      expect(nestedOf(html, `data-form="${lSquat}"`)).toBe("false");
      expect(nestedOf(html, `data-form="${lRow}"`)).toBe("true");
      expect(filled(html)).toBe(1);
    });

    it(`fills the form of a plain line with planned sets left (${locale})`, async () => {
      arrange(planOf([line({ id: lSquat, exercise_id: xSquat })]));
      const html = await draw(locale);
      expect(nestedOf(html, `data-form="${lSquat}"`)).toBe("false");
      expect(nestedOf(html, "data-free")).toBe("true");
      expect(filled(html)).toBe(1);
    });

    it(`keeps the free form filled when no planned set is left (${locale})`, async () => {
      arrange(planOf([line({ id: lSquat, exercise_id: xSquat, sets: 1 })]), [set(1, lSquat, xSquat)]);
      const html = await draw(locale);
      expect(nestedOf(html, `data-form="${lSquat}"`)).toBe("true");
      expect(nestedOf(html, "data-free")).toBe("false");
      expect(filled(html)).toBe(1);
    });
  }
});
