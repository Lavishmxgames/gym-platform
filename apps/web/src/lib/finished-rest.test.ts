import { createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { prescriptionSnapshotSchema, SNAPSHOT_COLUMNS, type PrescriptionSnapshot } from "@gym/shared";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

import { FinishedWorkout } from "@/components/workout/finished-view";
import { buildFinishedView, type FinishedInput } from "./finished-workout";

// The finished workout detail shows the rest of a line only as the saved prescription (migration 0034, issue 182). A copy saved before the
// migration holds null and shows nothing: the rest of today's routine is never read for a workout that has a copy. Everything is made up.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [sMain, lSquat, lRow, xSquat, xRow] = [id(10), id(20), id(21), id(30), id(31)];
const names = new Map([[xSquat, "Squat"], [xRow, "Row"]]);

const snapshot = (lineId: string, exerciseId: string, order: number, rest: number | null | undefined): PrescriptionSnapshot => ({
  workout_exercise_id: lineId,
  exercise_id: exerciseId,
  line_order: order,
  sets: 3,
  reps_min: 5,
  reps_max: 5,
  measure: "reps",
  per_side: false,
  load_rule: "total",
  load_type: "fixed_kg",
  percent_1rm: null,
  fixed_kg: 100,
  target_rpe: null,
  one_rep_max_kg: null,
  prescribed_load_kg: 100,
  prescription_text: null,
  unit_text: null,
  equipment: null,
  bar_kg: null,
  group_label: null,
  group_position: null,
  group_rounds: null,
  group_rest_seconds: null,
  ...(rest === undefined ? {} : { rest_seconds: rest }),
});

const build = (locale: "en" | "es", snapshots: PrescriptionSnapshot[], alert: string | null = null) => {
  const messages = locale === "es" ? es : en;
  const input: FinishedInput = {
    log: { performed_on: "2026-11-10", started_at: "2026-11-10T10:00:00Z", ended_at: "2026-11-10T10:40:00Z", workout_id: id(3), notes: null },
    unit: "kg",
    zone: "UTC",
    snapshots,
    sets: [],
    context: { id: id(3), title: "Upper day", kind: "gym", program_weeks: { week_number: 1, programs: { id: id(4), name: "Test block" } }, workout_sections: [{ id: sMain, position: 1, label: "Main", kind: "strength", workout_exercises: snapshots.map((s) => ({ id: s.workout_exercise_id })) }] },
    contextFailed: false,
    exerciseLoad: () => undefined,
    weeks: 4,
    livePlan: null,
    maxByExercise: new Map(),
    exerciseName: (exerciseId) => names.get(exerciseId) ?? "?",
    exerciseCategory: () => "strength",
    format: { day: () => "Tuesday 10 November", dayShort: () => "Tue 10 Nov", time: () => "10:00", minutes: () => 40 },
    t: createTranslator({ locale, messages: messages as never, namespace: "Finished" as never }) as never,
    tp: createTranslator({ locale, messages: messages as never, namespace: "Programs" as never }) as never,
  };
  const view = buildFinishedView(input);
  const html = renderToString(createElement(NextIntlClientProvider, { locale, messages, timeZone: "UTC", onError: (error: Error) => { throw error; }, children: createElement(FinishedWorkout, { view, intro: "x", retryHref: "/x", alert }) }));
  return { view, text: html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ") };
};

describe("the rest in the saved copy of a finished workout", () => {
  it("shows the saved rest of a line in the Prescribed box, in English and Spanish", () => {
    const copy = [snapshot(lSquat, xSquat, 1, 90)];
    const items = build("en", copy).view.blocks[0]!.items;
    expect(items[0]).toMatchObject({ kind: "lift", prescribed: { kind: "lift", source: "saved", rest: "Rest 90 s" } });
    expect(build("en", copy).text).toContain("Rest 90 s");
    expect(build("es", copy).text).toContain("Descanso 90 s");
  });

  it("shows a rest of zero seconds, which is a rest and not a missing one", () => {
    expect(build("en", [snapshot(lSquat, xSquat, 1, 0)]).text).toContain("Rest 0 s");
  });

  it("shows nothing for a copy saved before the migration (null, or no key at all)", () => {
    for (const rest of [null, undefined]) {
      const { view, text } = build("en", [snapshot(lSquat, xSquat, 1, rest), snapshot(lRow, xRow, 2, rest)]);
      for (const item of view.blocks[0]!.items) expect(item).toMatchObject({ prescribed: { rest: null } });
      expect(text).not.toMatch(/Rest \d/);
    }
  });

  it("keeps each line with its own rest", () => {
    const { view } = build("en", [snapshot(lSquat, xSquat, 1, 180), snapshot(lRow, xRow, 2, null)]);
    expect(view.blocks[0]!.items.map((item) => (item.kind === "lift" && item.prescribed.kind === "lift" ? item.prescribed.rest : "?"))).toEqual(["Rest 180 s", null]);
  });
});

describe("the row of the copy that is read", () => {
  it("asks for rest_seconds and accepts a number, null or a missing key, and refuses text", () => {
    expect(SNAPSHOT_COLUMNS).toContain("rest_seconds");
    const row = snapshot(lSquat, xSquat, 1, 90);
    expect(prescriptionSnapshotSchema.parse(row).rest_seconds).toBe(90);
    expect(prescriptionSnapshotSchema.parse({ ...row, rest_seconds: null }).rest_seconds).toBeNull();
    const without: Partial<PrescriptionSnapshot> = { ...row };
    delete without.rest_seconds;
    expect(prescriptionSnapshotSchema.parse(without).rest_seconds).toBeUndefined();
    expect(() => prescriptionSnapshotSchema.parse({ ...row, rest_seconds: "90" })).toThrow();
  });
});

describe("the answer to a refused delete of a set of a finished workout (issue 181)", () => {
  it("shows a safe message in a polite status region in both languages, and none without the refusal", () => {
    const copy = [snapshot(lSquat, xSquat, 1, 90)];
    expect(build("en", copy, en.Finished.setFinished).text).toContain("A finished workout is read only, its sets cannot be removed");
    expect(build("es", copy, es.Finished.setFinished).text).toContain("Un entrenamiento terminado es de solo lectura, sus series no se pueden quitar");
    expect(build("en", copy).text).not.toContain("read only, its sets");
  });
});
