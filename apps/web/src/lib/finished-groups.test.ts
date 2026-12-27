import { createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PrescriptionSnapshot } from "@gym/shared";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

import { FinishedWorkout } from "@/components/workout/finished-view";
import { buildFinishedView, type FinishedInput } from "./finished-workout";
import type { SetRow } from "./workout-data";

// The finished workout detail with groups of exercises done back to back (issue 146): the group the line had when the workout ended is read
// from the saved copy, the group frame wraps its exercises, and the sets that were recorded stay under each exercise, none hidden.
// Prescribed (the copy) and performed (the sets) stay in their own boxes. Everything is made up.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [sMain, lRow, lPush, lCurl, lSolo] = [id(10), id(20), id(21), id(22), id(23)];
const [xRow, xPush, xCurl, xSolo] = [id(30), id(31), id(32), id(33)];
const names = new Map([[xRow, "Dumbbell row"], [xPush, "Push-up"], [xCurl, "Cable curl"], [xSolo, "Squat"]]);

const snapshot = (lineId: string, exerciseId: string, order: number, group: Partial<PrescriptionSnapshot> = {}): PrescriptionSnapshot => ({
  workout_exercise_id: lineId,
  exercise_id: exerciseId,
  line_order: order,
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
  one_rep_max_kg: null,
  prescribed_load_kg: null,
  prescription_text: null,
  unit_text: null,
  equipment: null,
  bar_kg: null,
  group_label: null,
  group_position: null,
  group_rounds: null,
  group_rest_seconds: null,
  ...group,
});
const inGroup = (position: number, rest: number | null = 90) => ({ group_label: "A", group_position: position, group_rounds: 3, group_rest_seconds: rest });
const set = (n: number, lineId: string, exerciseId: string): SetRow =>
  ({ id: id(1000 + n * 10 + Number(lineId.slice(-2))), exercise_id: exerciseId, workout_exercise_id: lineId, planned_line_id: lineId, measure: "reps", set_number: n, reps: 10, load_kg: null, bar_kg: null, entered_value: null, entered_unit: null, rpe: null, load_rule: "total", per_side: false }) as SetRow;

const build = (locale: "en" | "es", snapshots: PrescriptionSnapshot[], sets: SetRow[]) => {
  const messages = locale === "es" ? es : en;
  const input: FinishedInput = {
    log: { performed_on: "2026-11-10", started_at: "2026-11-10T10:00:00Z", ended_at: "2026-11-10T10:40:00Z", workout_id: id(3), notes: null },
    unit: "kg",
    zone: "UTC",
    snapshots,
    sets,
    context: { id: id(3), title: "Upper day", kind: "gym", program_weeks: { week_number: 1, programs: { id: id(4), name: "Test block" } }, workout_sections: [{ id: sMain, position: 1, label: "Accessories", kind: "strength", workout_exercises: snapshots.map((s) => ({ id: s.workout_exercise_id })) }] },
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
  const html = renderToString(createElement(NextIntlClientProvider, { locale, messages, timeZone: "UTC", onError: (error: Error) => { throw error; }, children: createElement(FinishedWorkout, { view, intro: "x", retryHref: "/x" }) }));
  return { view, html };
};
const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

describe("the time of a distance in a finished workout (issue 193)", () => {
  it("is shown after the distance, and no load is made up", () => {
    const run = { ...set(1, lSolo, xSolo), measure: "meters", reps: 5200, duration_seconds: 1745 } as SetRow;
    const { html } = build("en", [snapshot(lSolo, xSolo, 1)], [run]);
    expect(plain(html)).toContain("5200 m · 29:05");
  });
});

const copy = [snapshot(lRow, xRow, 1, inGroup(1)), snapshot(lPush, xPush, 2, inGroup(2)), snapshot(lCurl, xCurl, 3), snapshot(lSolo, xSolo, 4)];

describe("the finished workout with a group in the saved copy", () => {
  it("carries the group of each line from the copy, and nothing for the plain lines", () => {
    const { view } = build("en", copy, []);
    const items = view.blocks[0]!.items;
    expect(items.map((item) => item.group ?? null)).toEqual([
      { label: "A", position: 1, rounds: 3, restSeconds: 90 },
      { label: "A", position: 2, rounds: 3, restSeconds: 90 },
      null,
      null,
    ]);
  });

  it("draws the group as one frame with its name, rounds and rest, and each exercise with its number", () => {
    const { html } = build("en", copy, []);
    const text = plain(html);
    expect(text).toContain("Superset A, 3 rounds, rest 90 s");
    expect(text).toContain("A1");
    expect(text).toContain("A2");
    expect(html.match(/aria-label="Superset A, 3 rounds, rest 90 s"/g)).toHaveLength(1);
    const frame = html.slice(html.indexOf('aria-label="Superset A'));
    expect(frame.indexOf("Dumbbell row")).toBeLessThan(frame.indexOf("Push-up"));
    expect(frame.indexOf("Push-up")).toBeLessThan(frame.indexOf("Cable curl"));
    // The line after the group is outside it
    expect(html.slice(0, html.indexOf("Cable curl"))).toContain("Push-up");
  });

  it("speaks Spanish", () => {
    expect(plain(build("es", copy, []).html)).toContain("Biserie A, 3 rondas, descanso 90 s");
  });

  it("keeps every recorded set under its own exercise, prescribed and performed in separate boxes, none hidden", () => {
    const sets = [set(1, lRow, xRow), set(2, lRow, xRow), set(3, lRow, xRow), set(4, lRow, xRow), set(1, lPush, xPush)];
    const { html, view } = build("en", copy, sets);
    const row = view.blocks[0]!.items[0]!;
    expect(row.kind === "lift" && row.performed.sets).toHaveLength(4);
    // Four sets of the first exercise, the fourth beyond the 3 rounds of the plan, all drawn
    const text = plain(html);
    expect(text).toContain("4 of 3 sets");
    expect((html.match(/Exercise 1 of group A/g) ?? []).length).toBeGreaterThanOrEqual(1);
    expect(html).toContain("Prescribed");
    expect(html).toContain("Performed");
    // The sets sit in the box of Performed, not mixed into the group header
    expect(html.indexOf("Superset A")).toBeLessThan(html.indexOf("Performed"));
  });

  it("shows a copy saved before groups (null columns) exactly as before: no frame, no number", () => {
    const old = [snapshot(lRow, xRow, 1), snapshot(lPush, xPush, 2)];
    const { html, view } = build("en", old, []);
    expect(view.blocks[0]!.items.every((item) => !item.group)).toBe(true);
    expect(html).not.toContain("Superset");
    expect(plain(html)).not.toContain("A1");
  });

  it("says nothing about a rest that the plan did not give, and no rest for 0", () => {
    const none = [snapshot(lRow, xRow, 1, inGroup(1, null)), snapshot(lPush, xPush, 2, inGroup(2, null))];
    expect(plain(build("en", none, []).html)).toContain("Superset A, 3 rounds ");
    expect(plain(build("en", none, []).html)).not.toContain("3 rounds, rest");
    const zero = [snapshot(lRow, xRow, 1, inGroup(1, 0)), snapshot(lPush, xPush, 2, inGroup(2, 0))];
    expect(plain(build("en", zero, []).html)).toContain("Superset A, 3 rounds, no rest");
  });

  it("has no inline style, no score and no judgment words in the group", () => {
    const { html } = build("en", copy, [set(1, lRow, xRow)]);
    expect(html).not.toMatch(/\sstyle=/);
    expect(plain(html)).not.toMatch(/\b(points|record|personal best|great|failed|good job)\b/i);
  });
});
