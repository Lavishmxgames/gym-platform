import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../../messages/en.json";
import es from "../../../../../messages/es.json";

// The detail of a finished workout (issue 152): the saved copy of what was prescribed beside the sets as they were recorded. The tests record
// every query and render the answer with the real messages. An open workout keeps the logging page, see log-pages.test.ts.

type Call = { method: string; args: unknown[] };
type Result = { data?: unknown; error?: { code?: string; message?: string } | null; count?: number | null };

const mocks = vi.hoisted(() => ({
  locale: "es" as "es" | "en",
  getUser: vi.fn(),
  redirect: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  results: new Map<string, Result[]>(),
  recorded: [] as { table: string; calls: { method: string; args: unknown[] }[] }[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    from: (table: string) => {
      const calls: Call[] = [];
      mocks.recorded.push({ table, calls });
      const result: Result = mocks.results.get(table)?.shift() ?? { data: [] };
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "gt", "in", "not", "is", "order", "limit", "maybeSingle"]) {
        builder[method] = (...args: unknown[]) => {
          calls.push({ method, args });
          return builder;
        };
      }
      builder.then = (resolve: (value: unknown) => unknown) => resolve({ error: null, count: null, ...result });
      return builder;
    },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, Link: "a" }));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("@/components/set-form", () => ({ SetForm: () => null }));
vi.mock("@/app/actions/workouts", () => ({ deleteSetAction: () => undefined, finishWorkoutAction: () => undefined, discardWorkoutAction: () => undefined, startWorkoutAction: () => undefined }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const messages = { es: (await import("../../../../../messages/es.json")).default, en: (await import("../../../../../messages/en.json")).default };
  return { getTranslations: async (namespace: string) => createTranslator({ locale: mocks.locale, messages: messages[mocks.locale] as never, namespace: namespace as never }) };
});

import WorkoutPage from "./[id]/page";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const user = id(1);
const log = id(2);
const workout = id(3);
const program = id(4);
const [sWarm, sMain, sAcc] = [id(10), id(11), id(12)];
const [lBike, lMob, lDead, lPress, lInc, lPlank] = [id(20), id(21), id(22), id(23), id(24), id(25)];
const [xDead, xPress, xInc, xPlank, xMob, xBike, xSquat] = [id(30), id(31), id(32), id(33), id(34), id(35), id(36)];

const render = (element: ReactElement) =>
  renderToString(createElement(NextIntlClientProvider, { locale: mocks.locale, messages: mocks.locale === "es" ? es : en, timeZone: "UTC", onError: (error: Error) => { throw error; }, children: element }));
const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ");
const filled = (html: string) => [...html.matchAll(/<(?:a|button)\b[^>]*\bbg-(?:accent|primary)\b[^>]*>[\s\S]*?<\/(?:a|button)>/g)].length;
const calls = (table: string) => mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls);
const tablesRead = () => mocks.recorded.map((entry) => entry.table);

const snap = (overrides: Record<string, unknown> = {}) => ({
  workout_exercise_id: lDead,
  exercise_id: xDead,
  line_order: 1,
  sets: 3,
  reps_min: 6,
  reps_max: 6,
  measure: "reps",
  per_side: false,
  load_rule: "total",
  load_type: "fixed_kg",
  percent_1rm: null,
  fixed_kg: "90.000",
  target_rpe: null,
  one_rep_max_kg: null,
  prescribed_load_kg: "90.000",
  prescription_text: null,
  unit_text: null,
  equipment: "barra olímpica",
  bar_kg: "20.00",
  ...overrides,
});
const noteSnap = (lineId: string, exerciseId: string, order: number, text: string) =>
  snap({ workout_exercise_id: lineId, exercise_id: exerciseId, line_order: order, sets: null, reps_min: null, reps_max: null, load_type: "bodyweight", fixed_kg: null, prescribed_load_kg: null, equipment: null, bar_kg: null, prescription_text: text });

const fullCopy = [
  noteSnap(lBike, xBike, 1, "Bicicleta suave 5 minutos"),
  noteSnap(lMob, xMob, 2, "Movilidad de cadera, 2 vueltas"),
  snap({ line_order: 3 }),
  snap({ workout_exercise_id: lPress, exercise_id: xPress, line_order: 4, sets: 4, fixed_kg: "40.000", prescribed_load_kg: "40.000" }),
  snap({ workout_exercise_id: lInc, exercise_id: xInc, line_order: 5, sets: 3, reps_min: 10, reps_max: 10, load_rule: "per_dumbbell", fixed_kg: "18.000", prescribed_load_kg: "18.000", equipment: "mancuernas", bar_kg: null }),
  snap({ workout_exercise_id: lPlank, exercise_id: xPlank, line_order: 6, sets: 3, reps_min: 40, reps_max: 40, measure: "seconds", load_type: "bodyweight", fixed_kg: null, prescribed_load_kg: null, equipment: null, bar_kg: null }),
];

const set = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: id(1000 + n + Number(overrides.salt ?? 0)),
  exercise_id: xDead,
  workout_exercise_id: lDead,
  planned_line_id: lDead,
  measure: "reps",
  set_number: n,
  reps: 6,
  load_kg: 90,
  bar_kg: 20,
  entered_value: 90,
  entered_unit: "kg",
  rpe: null,
  load_rule: "total",
  per_side: false,
  ...overrides,
});
const bodyweightSet = (n: number, seconds: number) => set(n, { exercise_id: xPlank, workout_exercise_id: lPlank, planned_line_id: lPlank, measure: "seconds", reps: seconds, load_kg: null, bar_kg: null, entered_value: null, entered_unit: null, salt: 50 });

const exerciseRow = (exerciseId: string, slug: string, name: string, category = "strength") => ({
  id: exerciseId,
  slug,
  category,
  default_bar_id: null,
  exercise_translations: [{ locale: "es", name }, { locale: "en", name: slug }],
});
const exercises = [
  exerciseRow(xDead, "romanian-deadlift", "Peso muerto rumano"),
  exerciseRow(xPress, "overhead-press", "Press militar"),
  exerciseRow(xInc, "incline-press", "Press inclinado con mancuernas"),
  exerciseRow(xPlank, "plank", "Plancha", "core"),
  exerciseRow(xMob, "hip-mobility", "Movilidad de cadera", "mobility"),
  exerciseRow(xBike, "bike", "Bicicleta"),
  exerciseRow(xSquat, "back-squat", "Sentadilla"),
];

const section = (sectionId: string, position: number, label: string, kind: string, lineIds: string[]) => ({ id: sectionId, position, label, kind, workout_exercises: lineIds.map((lineId) => ({ id: lineId })) });
const context = (overrides: Record<string, unknown> = {}) => ({
  id: workout,
  title: "Fuerza B",
  kind: "gym",
  program_weeks: { week_number: 2, programs: { id: program, name: "Fuerza base" } },
  workout_sections: [section(sWarm, 1, "Calentamiento", "warmup", [lBike, lMob]), section(sMain, 2, "Fuerza principal", "strength", [lDead, lPress]), section(sAcc, 3, "Accesorios", "strength", [lInc, lPlank])],
  ...overrides,
});

type Arrange = {
  workoutId?: string | null;
  notes?: string | null;
  started?: string | null;
  ended?: string;
  snapshots?: unknown[] | { error: { code: string } };
  sets?: unknown[];
  context?: Result;
  plan?: Result;
  profile?: unknown;
  maxes?: unknown[];
  weeks?: number | null;
};
const profileOf = (overrides: Record<string, unknown> = {}) => ({ display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: "America/Mexico_City", ...overrides });

function arrange(options: Arrange = {}) {
  const workoutId = options.workoutId === undefined ? workout : options.workoutId;
  mocks.results.set("workout_logs", [
    { data: { id: log, workout_id: workoutId, performed_on: "2026-11-04", started_at: options.started === undefined ? "2026-11-05T00:12:00Z" : options.started, ended_at: options.ended ?? "2026-11-05T01:16:00Z", notes: options.notes ?? null } },
  ]);
  mocks.results.set("set_logs", [{ data: options.sets ?? [] }]);
  const snapshots = options.snapshots ?? fullCopy;
  mocks.results.set("workout_log_prescriptions", [Array.isArray(snapshots) ? { data: snapshots } : { data: null, error: snapshots.error }]);
  mocks.results.set("profiles", [{ data: "profile" in options ? options.profile : profileOf() }]);
  mocks.results.set("workouts", [options.context ?? { data: context() }, ...(options.plan ? [options.plan] : [])]);
  mocks.results.set("exercises", [{ data: exercises }]);
  mocks.results.set("program_weeks", [{ data: null, count: options.weeks === undefined ? 4 : options.weeks }]);
  mocks.results.set("one_rep_maxes", [{ data: options.maxes ?? [] }]);
}

const fullSets = [
  set(1), set(2), set(3, { reps: 5 }),
  set(1, { exercise_id: xPress, workout_exercise_id: lPress, planned_line_id: lPress, load_kg: 40, entered_value: 40, salt: 10 }),
  set(2, { exercise_id: xPress, workout_exercise_id: lPress, planned_line_id: lPress, load_kg: 40, entered_value: 40, salt: 10 }),
  set(1, { exercise_id: xInc, workout_exercise_id: lInc, planned_line_id: lInc, load_kg: 18, bar_kg: null, entered_value: 18, load_rule: "per_dumbbell", reps: 10, salt: 20 }),
  set(2, { exercise_id: xInc, workout_exercise_id: lInc, planned_line_id: lInc, load_kg: 18, bar_kg: null, entered_value: 18, load_rule: "per_dumbbell", reps: 10, salt: 20 }),
  bodyweightSet(1, 40),
  bodyweightSet(2, 40),
  bodyweightSet(3, 35),
];

const page = async (search: Record<string, string> = {}) => render((await WorkoutPage({ params: Promise.resolve({ locale: mocks.locale, id: log }), searchParams: Promise.resolve(search) })) as ReactElement);

let trace: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  mocks.locale = "es";
  mocks.recorded.length = 0;
  mocks.results.clear();
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } } });
  mocks.redirect.mockReset();
  mocks.notFound.mockClear();
  trace = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => trace.mockRestore());

describe("a finished workout with the saved copy", () => {
  it("draws the header: a way back to History, the title, the Finished chip with words, the date and what Prescribed and Performed mean", async () => {
    arrange({ sets: fullSets });
    const html = await page();
    const text = plain(html);
    expect(html).toMatch(/<a href="\/app\/programs\/history"[^>]*>[\s\S]*?Historial<\/a>/);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toMatch(/<h1[^>]*>Fuerza B<\/h1>/);
    expect(html).toMatch(/data-state="done"[^>]*>[\s\S]*?Terminado<\/span>/);
    expect(text).toContain("Miércoles, 4 de noviembre de 2026. Prescrito es la copia guardada al terminar. Realizado son las series que registraste.");
  });

  it("summarizes the date, the duration with the hours in the time zone of the person, the sets done of the prescribed, and the routine with its week", async () => {
    arrange({ sets: fullSets });
    const text = plain(await page());
    expect(text).toContain("Mié 4 nov");
    expect(text).toContain("2026");
    expect(text).toContain("64 min");
    // 00:12 UTC is 18:12 the day before in Mexico City
    expect(text).toContain("18:12 a 19:16");
    // 3 + 2 + 2 + 3 sets done of 3 + 4 + 3 + 3 prescribed (a line counts at most the sets it prescribed)
    expect(text).toContain("10 de 13");
    expect(text).toContain("hechas de las prescritas");
    expect(text).toContain("Fuerza base");
    expect(text).toContain("Semana 2 de 4");
  });

  it("shows no duration and no hours for a past session logged afterwards, only its own day (issue 325)", async () => {
    arrange({ sets: fullSets, started: "2026-11-09T18:00:00Z", ended: "2026-11-09T18:03:00Z" });
    const text = plain(await page());
    expect(text).toContain("Mié 4 nov");
    expect(text).toContain("Sin dato");
    expect(text).not.toContain("3 min");
    expect(text).not.toContain("12:00 a");
  });

  it("numbers the blocks with their names and counts, in the order of the routine", async () => {
    arrange({ sets: fullSets });
    const html = await page();
    const text = plain(html);
    const names = ["Calentamiento", "Fuerza principal", "Accesorios"].map((name) => text.indexOf(name));
    expect(names.every((index) => index > -1)).toBe(true);
    expect(names).toEqual([...names].sort((a, b) => a - b));
    expect(text).toContain("Bloque 1:");
    expect(text).toContain("Bloque 3:");
    expect(text).toContain("2 notas libres");
    expect(text).toContain("2 ejercicios");
  });

  it("shows each exercise with Prescribed from the saved copy beside Performed, in separate boxes", async () => {
    arrange({ sets: fullSets });
    const html = await page();
    const dead = html.slice(html.indexOf("Peso muerto rumano"), html.indexOf("Press militar"));
    const text = plain(dead);
    expect(text).toContain("Prescrito");
    expect(text).toContain("3 × 6");
    expect(text).toContain("90 kg");
    expect(text).toContain("Equipo: barra olímpica");
    expect(text).toContain("Peso de la barra: 20 kg");
    expect(text).toContain("Realizado");
    expect(text).toContain("3 de 3 series");
    expect(text).toContain("6 reps");
    expect(text).toContain("5 reps");
    expect(text).toContain("Carga total, con la barra incluida.");
    // The two boxes are two elements, the first one is a thin line box and the second a light blue one
    expect(dead.indexOf("border-gray/40")).toBeGreaterThan(-1);
    expect(dead.indexOf("bg-tint")).toBeGreaterThan(dead.indexOf("border-gray/40"));
    expect(dead).toContain("md:grid-cols-2");
  });

  it("reads the rule of the load as it was saved: per dumbbell has no bar, bodyweight has no load", async () => {
    arrange({ sets: fullSets });
    const html = await page();
    const incline = plain(html.slice(html.indexOf("Press inclinado con mancuernas"), html.indexOf("Plancha")));
    expect(incline).toContain("Carga por mancuerna.");
    expect(incline).toContain("Equipo: mancuernas");
    expect(incline).not.toContain("Peso de la barra");
    expect(incline).toContain("18 kg");
    const plank = plain(html.slice(html.indexOf("Plancha")));
    expect(plank).toContain("3 × 40 s");
    expect(plank).toContain("40 s");
    expect(plank).toContain("35 s");
    expect(plank).toContain("3 de 3 series");
    expect(plank).not.toContain("kg");
  });

  it("draws the free text lines with no sets, with their word, their text and no Performed box", async () => {
    arrange({ sets: fullSets });
    const html = await page();
    const warmup = html.slice(html.indexOf("Calentamiento"), html.indexOf("Fuerza principal"));
    const text = plain(warmup);
    expect(text).toContain("Prescrito, texto libre");
    expect(text).toContain("Bicicleta suave 5 minutos");
    expect(text).toContain("Prescrito, movilidad");
    expect(text).toContain("Movilidad de cadera, 2 vueltas");
    expect(text).toContain("Sin series: es texto libre y no se registra.");
    expect(text).not.toContain("Realizado");
  });

  it("shows the sets as they were recorded: the stored load with the value that was typed, never recomputed from the maxes", async () => {
    // The saved prescription says 90 kg, the set says 85 kg: both are shown, each in its box, and no maximum is read
    arrange({ sets: [set(1, { load_kg: 85, entered_value: 85 })] });
    const html = await page();
    const dead = plain(html.slice(html.indexOf("Peso muerto rumano"), html.indexOf("Press militar")));
    expect(dead).toContain("90 kg");
    expect(dead).toContain("85 kg");
    expect(tablesRead()).not.toContain("one_rep_maxes");
    expect(tablesRead()).not.toContain("body_metrics");
  });

  it("keeps the value typed in pounds when the person uses pounds", async () => {
    arrange({ profile: profileOf({ weight_unit: "lb" }), sets: [set(1, { load_kg: 61.234, entered_value: 135, entered_unit: "lb", bar_kg: 20 })] });
    const text = plain(await page());
    expect(text).toContain("135 lb");
    expect(text).not.toContain("61.23");
  });

  it("is read only: no form, no button, no filled button and no discard control", async () => {
    arrange({ sets: fullSets });
    const html = await page();
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<input");
    expect(filled(html)).toBe(0);
    expect(plain(html)).not.toMatch(/Descartar|Terminar entrenamiento|Añadir serie/);
  });

  it("has no volume, no comparison with another workout, no record, no points and no body weight", async () => {
    arrange({ sets: fullSets });
    const text = plain(await page());
    for (const word of [/volumen/i, /r[eé]cord/i, /puntos/i, /anterior entrenamiento/i, /mejor que/i, /%/, /por encima|por debajo|superad/i]) expect(text).not.toMatch(word);
    expect(tablesRead()).not.toContain("body_metrics");
  });

  it("works in English", async () => {
    mocks.locale = "en";
    arrange({ sets: fullSets });
    const text = plain(await page());
    expect(text).toContain("Wednesday, November 4, 2026. Prescribed is the copy saved when you finished.");
    expect(text).toContain("Block 1:");
    expect(text).toContain("Week 2 of 4");
    expect(text).toContain("Total load, bar included.");
    expect(text).toContain("Load per dumbbell.");
    expect(text).toContain("Finished");
  });
});

describe("what is read", () => {
  it("asks for the own log, the sets and the copy of this log, the own profile and the names of the exercises of the workout only", async () => {
    arrange({ sets: fullSets });
    await page();
    const eqs = (table: string) => calls(table).filter((call) => call.method === "eq").map((call) => call.args);
    expect(eqs("workout_logs")).toEqual(expect.arrayContaining([["id", log], ["user_id", user]]));
    expect(eqs("set_logs")).toEqual([["workout_log_id", log]]);
    expect(eqs("workout_log_prescriptions")).toEqual([["workout_log_id", log]]);
    expect(calls("workout_log_prescriptions").find((call) => call.method === "order")?.args).toEqual(["line_order"]);
    expect(String(calls("workout_log_prescriptions").find((call) => call.method === "select")?.args[0])).toContain("prescription_text, unit_text, equipment, bar_kg");
    expect(eqs("profiles")).toEqual([["id", user]]);
    const named = calls("exercises").find((call) => call.method === "in")?.args as [string, string[]];
    expect(named[0]).toBe("id");
    expect([...named[1]].sort()).toEqual([xBike, xDead, xInc, xMob, xPlank, xPress].sort());
    expect(calls("exercises").find((call) => call.method === "limit")?.args).toEqual([1000]);
    expect(new Set(tablesRead())).toEqual(new Set(["workout_logs", "set_logs", "workout_log_prescriptions", "profiles", "workouts", "exercises", "program_weeks"]));
  });

  it("never reads the plan or the maxes of today when the copy exists", async () => {
    arrange({ sets: fullSets });
    await page();
    expect(tablesRead().filter((table) => table === "workouts")).toHaveLength(1);
    expect(tablesRead()).not.toContain("one_rep_maxes");
  });

  it("answers 404 for a log that is not the own one", async () => {
    mocks.results.set("workout_logs", [{ data: null }]);
    await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(tablesRead()).toEqual(["workout_logs"]);
  });

  it("stops the page when the copy, the sets or the profile cannot be read, and when the copy has an unexpected shape", async () => {
    arrange({ snapshots: { error: { code: "57P01" } } });
    await expect(page()).rejects.toThrow("workout unavailable");
    arrange({ snapshots: [snap({ load_rule: "mystery" })] });
    await expect(page()).rejects.toThrow("workout snapshot unavailable");
    arrange();
    mocks.results.set("set_logs", [{ data: null, error: { code: "XX000" } }]);
    await expect(page()).rejects.toThrow("workout unavailable");
    arrange();
    mocks.results.set("profiles", [{ data: null, error: { code: "XX000" } }]);
    await expect(page()).rejects.toThrow("workout unavailable");
  });
});

describe("variants", () => {
  it("older than the copy: today's routine in the left box, labelled and with a notice, and the rest period", async () => {
    const live = {
      id: workout,
      weekday: 3,
      title: "Fuerza B",
      kind: "gym",
      workout_sections: [
        {
          id: sMain,
          position: 2,
          label: "Fuerza principal",
          kind: "strength",
          duration_minutes: null,
          workout_exercises: [
            { id: lDead, exercise_id: xDead, position: 1, sets: 3, reps_min: 6, reps_max: 6, measure: "reps", per_side: false, load_rule: "total", load_type: "percent_1rm", percent_1rm: 75, fixed_kg: null, target_rpe: null, rest_seconds: 120, tempo: null, notes: null, prescription_text: null, unit_text: null, equipment: "barra olímpica", bar_kg: 20 },
          ],
        },
      ],
    };
    arrange({
      snapshots: [],
      sets: [set(1, { load_kg: 85, entered_value: 85 })],
      context: { data: context({ workout_sections: [section(sMain, 2, "Fuerza principal", "strength", [lDead])] }) },
      plan: { data: live },
      maxes: [{ id: id(60), exercise_id: xDead, value_kg: 120, entered_value: 120, entered_unit: "kg", bar_id: null, measured_on: "2026-11-01", source: "test", created_at: "2026-11-01T10:00:00Z" }],
    });
    const html = await page();
    const text = plain(html);
    expect(text).toContain("Entrenamiento anterior a la copia de lo prescrito.");
    expect(text).toContain("Lo prescrito que ves es el de la rutina de hoy y puede no ser el de ese día.");
    expect(text).toContain("Prescrito, de la rutina de hoy");
    // 75 percent of the 120 kg of today
    expect(text).toContain("75% of 1RM".replace("% of 1RM", "")); // the percent is spoken by the line text of the program
    expect(text).toContain("90 kg");
    expect(text).toContain("Descanso 120 s");
    expect(text).toContain("85 kg");
    // Without a copy there is no "saved copy" sentence, and the sets are only counted
    expect(text).not.toContain("Prescrito es la copia guardada");
    expect(text).toContain("1 de 3 series");
    expect(text).toContain("1 serie registrada");
    expect(tablesRead()).toContain("one_rep_maxes");
  });

  it("the routine changed afterwards: the copy is shown, a notice says so, and a line the routine lost has its own block", async () => {
    arrange({
      sets: fullSets,
      // The lines of the press and the plank are no longer in the routine
      context: { data: context({ workout_sections: [section(sWarm, 1, "Calentamiento", "warmup", [lBike, lMob]), section(sMain, 2, "Fuerza principal", "strength", [lDead]), section(sAcc, 3, "Accesorios", "strength", [lInc])] }) },
    });
    const html = await page();
    const text = plain(html);
    expect(text).toContain("La rutina cambió después de este entrenamiento.");
    expect(text).toContain("Se muestra lo prescrito que se guardó al terminar.");
    expect(text).toContain("Líneas que la rutina ya no tiene");
    expect(text).toContain("Press militar");
    expect(text).toContain("Plancha");
    expect(text).toContain("3 × 6");
    expect(text).not.toContain("Entrenamiento anterior a la copia");
  });

  it("does not say the routine changed when a line was added to it afterwards", async () => {
    arrange({ sets: fullSets, context: { data: context({ workout_sections: [section(sWarm, 1, "Calentamiento", "warmup", [lBike, lMob, id(90)]), section(sMain, 2, "Fuerza principal", "strength", [lDead, lPress]), section(sAcc, 3, "Accesorios", "strength", [lInc, lPlank])] }) } });
    expect(plain(await page())).not.toContain("La rutina cambió");
  });

  it("a set that answers a line the copy does not have also says the routine changed", async () => {
    arrange({ sets: [...fullSets, set(1, { exercise_id: xSquat, workout_exercise_id: id(91), planned_line_id: id(91), salt: 70 })] });
    expect(plain(await page())).toContain("La rutina cambió después de este entrenamiento.");
  });

  it("a removed routine: the copy is all there is, no routine and no blocks, and the plan is not read", async () => {
    arrange({ workoutId: null, sets: fullSets });
    const html = await page();
    const text = plain(html);
    expect(tablesRead()).not.toContain("workouts");
    expect(tablesRead()).not.toContain("program_weeks");
    expect(html).toMatch(/<h1[^>]*>Entrenamiento<\/h1>/);
    expect(text).toContain("Rutina eliminada");
    expect(text).toContain("Bloque 1:");
    expect(text).toContain("Ejercicios");
    expect(text).toContain("3 × 6");
    expect(text).not.toContain("La rutina cambió");
  });

  it("matches the sets to the copy through the copy of the line id when the line and the routine are gone", async () => {
    arrange({ workoutId: null, sets: [set(1, { workout_exercise_id: null, planned_line_id: lDead }), set(2, { workout_exercise_id: null, planned_line_id: lDead })] });
    const text = plain(await page());
    expect(text).toContain("2 de 3 series");
  });

  it("a free workout: no prescription, no routine, the sets counted, and no notice", async () => {
    arrange({ workoutId: null, snapshots: [], sets: [set(1, { exercise_id: xSquat, workout_exercise_id: null, planned_line_id: null, load_kg: 100, entered_value: 100, salt: 80 }), set(2, { exercise_id: xSquat, workout_exercise_id: null, planned_line_id: null, load_kg: 100, entered_value: 100, salt: 80 })] });
    const html = await page();
    const text = plain(html);
    expect(html).toMatch(/<h1[^>]*>Entrenamiento libre<\/h1>/);
    expect(text).toContain("Sin prescripción. Fue un entrenamiento libre.");
    expect(text).toContain("Sin rutina");
    expect(text).toContain("2 series hechas");
    expect(text).toContain("100 kg");
    expect(text).not.toContain("Entrenamiento anterior a la copia");
    expect(text).not.toContain("Prescrito es la copia guardada");
    expect(tablesRead()).not.toContain("workouts");
  });

  it("a session of a run and mobility: every line is free text, nothing to log, no performed box", async () => {
    arrange({
      snapshots: [noteSnap(lBike, xBike, 1, "Carrera suave 30 minutos"), noteSnap(lMob, xMob, 2, "Movilidad de cadera y tobillo")],
      context: { data: context({ title: "Carrera y movilidad", kind: "run", workout_sections: [section(sMain, 1, "Carrera", "mobility", [lBike, lMob])] }) },
    });
    const html = await page();
    const text = plain(html);
    expect(html).toMatch(/<h1[^>]*>Carrera y movilidad<\/h1>/);
    expect(text).toContain("Sin series");
    expect(text).toContain("solo texto libre, no se registra");
    expect(text).toContain("Prescrito, carrera");
    expect(text).toContain("2 notas libres");
    expect(html).not.toContain("Realizado</p>");
    expect(text).not.toContain("Sin series registradas");
  });

  it("a line of the copy with no sets done says so", async () => {
    arrange({ sets: [] });
    const text = plain(await page());
    expect(text).toContain("Sin series registradas");
    expect(text).toContain("Sin series");
  });

  it("an exercise added by hand to a workout that had a routine is listed apart", async () => {
    arrange({ sets: [...fullSets, set(1, { exercise_id: xSquat, workout_exercise_id: null, planned_line_id: null, load_kg: 60, entered_value: 60, salt: 90 })] });
    const text = plain(await page());
    expect(text).toContain("Ejercicios añadidos");
    expect(text).toContain("Sentadilla");
    expect(text).toContain("Lo añadiste tú, no estaba en la rutina.");
  });
});

describe("the note of the day", () => {
  it("is drawn with the text of the person, escaped, right after the summary", async () => {
    arrange({ sets: fullSets, notes: "Dormí poco. <b>El remo</b> se sintió pesado.\nLa rodilla bien." });
    const html = await page();
    expect(html).toContain("Nota del día");
    expect(html).toContain("&lt;b&gt;El remo&lt;/b&gt;");
    expect(html).not.toContain("<b>");
    expect(plain(html)).toContain("Dormí poco.");
    expect(html.indexOf("Nota del día")).toBeGreaterThan(html.indexOf("Resumen del entrenamiento"));
    expect(html.indexOf("Nota del día")).toBeLessThan(html.indexOf("Bloque 1:"));
  });

  it("is not drawn when there is none, and an empty or blank one counts as none", async () => {
    for (const notes of [null, "", "   \n "]) {
      arrange({ sets: fullSets, notes });
      expect(plain(await page())).not.toContain("Nota del día");
    }
  });
});

describe("fail closed", () => {
  it("an unreadable profile shows no load and no bar weight, never kilograms, and says why", async () => {
    arrange({ profile: { nonsense: true }, sets: fullSets });
    const html = await page();
    const text = plain(html);
    expect(text).not.toMatch(/\bkg\b|\blb\b/);
    expect(text).not.toContain("Peso de la barra");
    expect(text).toContain("No se muestran cargas porque no pudimos leer tu unidad de peso.");
    // What is not a weight is still there: the sets and reps, the equipment, the reps done and the seconds
    expect(text).toContain("3 × 6");
    expect(text).toContain("Equipo: barra olímpica");
    expect(text).toContain("6 reps");
    expect(text).toContain("35 s");
    expect(text).not.toContain("Carga total");
    // No hours either: the time zone is unknown
    expect(text).not.toContain("18:12");
    expect(text).toContain("64 min");
  });

  it("an unreadable profile hides the loads of a workout with no copy too, and does not read the maxes", async () => {
    const live = {
      id: workout,
      weekday: 3,
      title: "Fuerza B",
      kind: "gym",
      workout_sections: [
        { id: sMain, position: 2, label: "Fuerza principal", kind: "strength", duration_minutes: null, workout_exercises: [{ id: lDead, exercise_id: xDead, position: 1, sets: 3, reps_min: 6, reps_max: 6, measure: "reps", per_side: false, load_rule: "total", load_type: "percent_1rm", percent_1rm: 75, fixed_kg: null, target_rpe: null, rest_seconds: null, tempo: null, notes: null, prescription_text: null, unit_text: null, equipment: null, bar_kg: 20 }] },
      ],
    };
    arrange({ snapshots: [], profile: null, sets: [set(1)], context: { data: context({ workout_sections: [section(sMain, 2, "Fuerza principal", "strength", [lDead])] }) }, plan: { data: live } });
    const text = plain(await page());
    expect(text).not.toMatch(/\bkg\b|\blb\b/);
    expect(tablesRead()).not.toContain("one_rep_maxes");
  });
});

describe("the routine fails on its own", () => {
  it("a failed context read shows the exercises as one list, says why with a retry, and traces the block and the code only", async () => {
    arrange({ sets: fullSets, context: { data: null, error: { code: "57014", message: `secret ${user} user@example.com` } } });
    const html = await page();
    const text = plain(html);
    expect(text).toContain("No pudimos leer la rutina de este entrenamiento");
    expect(html).toContain(`href="/app/log/${log}"`);
    expect(text).toContain("Peso muerto rumano");
    expect(text).toContain("Bloque 1:");
    expect(text).not.toContain("Calentamiento");
    expect(text).not.toContain("La rutina cambió");
    expect(trace).toHaveBeenCalledWith("block failed", { block: "finished-context", code: "57014" });
    expect(JSON.stringify(trace.mock.calls)).not.toMatch(/secret|example\.com|00000000-0000/);
  });

  it("a context that does not fit its schema is a failed block, not a wrong screen", async () => {
    arrange({ sets: fullSets, context: { data: { id: "nope" } } });
    expect(plain(await page())).toContain("No pudimos leer la rutina de este entrenamiento");
    expect(trace).toHaveBeenCalledWith("block failed", { block: "finished-context", code: "invalid_shape" });
  });

  it("no total of weeks is not an error: the week is shown alone", async () => {
    arrange({ sets: fullSets, weeks: null });
    const text = plain(await page());
    expect(text).toContain("Semana 2");
    expect(text).not.toContain("Semana 2 de");
  });
});

describe("performed data is never hidden", () => {
  const noteSets = (lineId: string, exerciseId: string, count: number, salt: number) =>
    Array.from({ length: count }, (_, index) => set(index + 1, { exercise_id: exerciseId, workout_exercise_id: lineId, planned_line_id: lineId, load_kg: 30, bar_kg: null, entered_value: 30, salt }));

  it("a free text line of the copy with sets recorded shows them in a Performed box, and the summary counts the same sets", async () => {
    arrange({ snapshots: [noteSnap(lBike, xBike, 1, "Bicicleta suave")], sets: noteSets(lBike, xBike, 3, 5), context: { data: context({ workout_sections: [section(sWarm, 1, "Calentamiento", "warmup", [lBike])] }) } });
    const html = await page();
    const text = plain(html);
    expect(text).toContain("Bicicleta suave");
    expect(text).toContain("Es texto libre, pero se registraron series.");
    expect(text).toContain("3 series hechas");
    expect(html.match(/Realizado<\/p>/g)).toHaveLength(1);
    expect(text).toContain("30 kg");
    // The summary counts exactly the sets that are drawn
    expect(text).toContain("3 series registradas");
    expect(html.match(/<ol class="flex flex-col">[\s\S]*?<\/ol>/)![0].match(/<li/g)).toHaveLength(3);
  });

  it("a free text line of today's routine (no copy) with sets recorded shows them too", async () => {
    const live = {
      id: workout, weekday: 3, title: "Fuerza B", kind: "gym",
      workout_sections: [{ id: sWarm, position: 1, label: "Calentamiento", kind: "warmup", duration_minutes: null, workout_exercises: [{ id: lBike, exercise_id: xBike, position: 1, sets: null, reps_min: null, reps_max: null, measure: "reps", per_side: false, load_rule: "total", load_type: "bodyweight", percent_1rm: null, fixed_kg: null, target_rpe: null, rest_seconds: null, tempo: null, notes: null, prescription_text: "10 min suaves", unit_text: null, equipment: null, bar_kg: null }] }],
    };
    arrange({ snapshots: [], sets: noteSets(lBike, xBike, 2, 6), context: { data: context({ workout_sections: [section(sWarm, 1, "Calentamiento", "warmup", [lBike])] }) }, plan: { data: live } });
    const html = await page();
    expect(plain(html)).toContain("10 min suaves");
    expect(html.match(/Realizado<\/p>/g)).toHaveLength(1);
    expect(plain(html)).toContain("2 series registradas");
  });

  it("an old line with no data at all (no sets, reps or load) that has sets still shows them", async () => {
    const empty = snap({ sets: null, reps_min: null, reps_max: null, load_type: "rpe", target_rpe: null, fixed_kg: null, prescribed_load_kg: null, equipment: null, bar_kg: null });
    arrange({ snapshots: [empty], sets: noteSets(lDead, xDead, 2, 7), context: { data: context({ workout_sections: [section(sMain, 1, "Fuerza principal", "strength", [lDead])] }) } });
    const text = plain(await page());
    expect(text).toContain("Peso muerto rumano");
    expect(text).toContain("2 series hechas");
    expect(text).toContain("2 series registradas");
  });
});

describe("the bar and the copy of a line without equipment", () => {
  it("shows the bar weight recorded with a set, also in a free workout, and not when the unit is unknown", async () => {
    arrange({ workoutId: null, snapshots: [], sets: [set(1, { exercise_id: xSquat, workout_exercise_id: null, planned_line_id: null, load_kg: 100, bar_kg: 20, salt: 8 })] });
    expect(plain(await page())).toContain("Barra 20 kg");
    arrange({ workoutId: null, snapshots: [], profile: { nonsense: true }, sets: [set(1, { exercise_id: xSquat, workout_exercise_id: null, planned_line_id: null, load_kg: 100, bar_kg: 20, salt: 8 })] });
    const hidden = plain(await page());
    expect(hidden).not.toContain("Barra 20");
    expect(hidden).not.toMatch(/\bkg\b/);
  });

  it("draws a copy with null equipment and null bar with no equipment line and no bar weight", async () => {
    arrange({ snapshots: [snap({ equipment: null, bar_kg: null })], sets: [set(1, { bar_kg: null })], context: { data: context({ workout_sections: [section(sMain, 1, "Fuerza principal", "strength", [lDead])] }) } });
    const text = plain(await page());
    expect(text).toContain("3 × 6");
    expect(text).not.toContain("Equipo:");
    expect(text).not.toContain("Peso de la barra");
    expect(text).not.toContain("Barra ");
  });

  it("stops the page when the sets reach the read limit, instead of showing a cut list as complete", async () => {
    arrange({ sets: Array.from({ length: 1000 }, (_, index) => set(index + 1, { salt: 100 })) });
    await expect(page()).rejects.toThrow("workout unavailable");
  });
});

describe("a finished line with no weight given (issue 315)", () => {
  const bare = { load_type: "bodyweight", fixed_kg: null, prescribed_load_kg: null, equipment: null, bar_kg: null };
  const noLoad = { load_kg: null, bar_kg: null, entered_value: null, entered_unit: null };

  it.each([["en", "bodyweight"], ["es", "peso corporal"]] as const)("reads no bodyweight on an externally loaded exercise and keeps it on a bodyweight one (%s)", async (locale, word) => {
    mocks.locale = locale;
    arrange({ snapshots: [snap(bare), snap({ ...bare, workout_exercise_id: lPlank, exercise_id: xPlank, line_order: 2 })], sets: [set(1, noLoad)] });
    mocks.results.set("exercises", [{ data: [{ ...exercises[0], equipment: "barbell" }, { ...exercises[3], equipment: "bodyweight" }] }]);
    const html = await page();
    // The fixture shows the plank block after the other one: the first slice is the deadlift, the second the plank
    const [dead, plank] = [html.slice(html.indexOf(locale === "es" ? "Peso muerto rumano" : "romanian-deadlift"), html.indexOf(locale === "es" ? "Plancha" : ">plank<")), html.slice(html.indexOf(locale === "es" ? "Plancha" : ">plank<"))];
    expect(plain(dead)).not.toContain(word);
    expect(plain(dead)).toContain("3 × 6");
    expect(plain(plank)).toContain(word);
  });
});

describe("a finished workout with no saved copy and a line with no weight given (issue 315)", () => {
  it.each([["en", "bodyweight", "per dumbbell"], ["es", "peso corporal", "por mancuerna"]] as const)("reads the routine of today with the rule and no bodyweight (%s)", async (locale, word, rule) => {
    mocks.locale = locale;
    const live = {
      id: workout, weekday: 3, title: "Fuerza B", kind: "gym",
      workout_sections: [{ id: sMain, position: 1, label: "Fuerza principal", kind: "strength", duration_minutes: null, workout_exercises: [{ id: lDead, exercise_id: xDead, position: 1, sets: 3, reps_min: 6, reps_max: 6, measure: "reps", per_side: false, load_rule: "per_dumbbell", load_type: "bodyweight", percent_1rm: null, fixed_kg: null, target_rpe: null, rest_seconds: null, tempo: null, notes: null, prescription_text: null, unit_text: null, equipment: null, bar_kg: null }] }],
    };
    arrange({ snapshots: [], sets: [set(1, { load_kg: null, bar_kg: null, entered_value: null, entered_unit: null })], context: { data: context({ workout_sections: [section(sMain, 1, "Fuerza principal", "strength", [lDead])] }) }, plan: { data: live } });
    mocks.results.set("exercises", [{ data: [{ ...exercises[0], equipment: "dumbbell" }] }]);
    const text = plain(await page());
    expect(text).toContain("3 × 6");
    expect(text).toContain(rule);
    expect(text).not.toContain(word);
    expect(calls("exercises")[0]?.args[0]).toContain("equipment, default_load_rule");
  });
});
