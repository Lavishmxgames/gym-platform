import { describe, expect, it } from "vitest";
import { buildSetRecord, dayInTimeZone, formatDuration, setInputSchema, type SetInput } from "./workout";

const ids = {
  log: "00000000-0000-4000-8000-000000000001",
  exercise: "00000000-0000-4000-8000-000000000002",
  bar: "00000000-0000-4000-8000-000000000003",
};

const input = (overrides: Partial<SetInput> = {}): SetInput => ({
  workoutLogId: ids.log,
  exerciseId: ids.exercise,
  barId: ids.bar,
  reps: 5,
  workoutExerciseId: null,
  measure: "reps",
  weight: { value: 100, unit: "kg" },
  rpe: 8,
  durationSeconds: null,
  ...overrides,
});

describe("setInputSchema", () => {
  it("accepts a normal set", () => {
    expect(setInputSchema.safeParse(input()).success).toBe(true);
    expect(setInputSchema.safeParse(input({ barId: null, rpe: null })).success).toBe(true);
  });

  it("rejects values outside the range of a real set", () => {
    for (const bad of [
      input({ reps: 0 }),
      input({ reps: 201 }),
      input({ reps: 86401, measure: "seconds" }),
      input({ reps: 500001, measure: "meters" }),
      input({ reps: 5, measure: "reps", durationSeconds: 60 }),
      input({ reps: 5000, measure: "meters", durationSeconds: 0 }),
      input({ reps: 5000, measure: "meters", durationSeconds: 86401 }),
      input({ measure: "minutes" as never }),
      input({ workoutExerciseId: "x' OR '1'='1" }),
      input({ reps: 2.5 }),
      input({ weight: { value: 0, unit: "kg" } }),
      input({ weight: { value: -5, unit: "kg" } }),
      input({ weight: { value: 2001, unit: "kg" } }),
      input({ rpe: 0 }),
      input({ rpe: 11 }),
      input({ rpe: 7.3 }),
    ]) {
      expect(setInputSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("accepts more than 200 when the measure is seconds or meters, up to their ceiling", () => {
    expect(setInputSchema.safeParse(input({ reps: 300, measure: "seconds" })).success).toBe(true);
    expect(setInputSchema.safeParse(input({ reps: 3600, measure: "seconds" })).success).toBe(true);
    expect(setInputSchema.safeParse(input({ reps: 2000, measure: "meters" })).success).toBe(true);
  });

  it("fills the link and the measure for a free set", () => {
    const { workoutExerciseId, measure } = setInputSchema.parse({ ...input(), workoutExerciseId: undefined, measure: undefined });
    expect([workoutExerciseId, measure]).toEqual([null, "reps"]);
  });

  it("accepts a missing weight, the server decides if the line allows it", () => {
    expect(setInputSchema.safeParse(input({ weight: null })).success).toBe(true);
  });

  it("accepts half points of effort", () => {
    expect(setInputSchema.safeParse(input({ rpe: 7.5 })).success).toBe(true);
  });

  it("rejects ids that are not UUIDs, a typo or an injection attempt", () => {
    for (const bad of ["1", "", "x' OR '1'='1", "00000000-0000-4000-8000-00000000000", "../other"]) {
      expect(setInputSchema.safeParse(input({ exerciseId: bad })).success, bad).toBe(false);
      expect(setInputSchema.safeParse(input({ workoutLogId: bad })).success, bad).toBe(false);
      expect(setInputSchema.safeParse(input({ barId: bad })).success, bad).toBe(false);
    }
  });
});

describe("buildSetRecord", () => {
  it("stores the total in kilograms with the bar and the plates per side", () => {
    const built = buildSetRecord(input(), { weightKg: 20 }, 1);
    expect(built).toMatchObject({ ok: true, platesPerSideKg: 40 });
    if (!built.ok) throw new Error("expected a record");
    expect(built.record).toEqual({
      workout_log_id: ids.log,
      exercise_id: ids.exercise,
      set_number: 1,
      reps: 5,
      load_kg: 100,
      bar_id: ids.bar,
      bar_kg: 20,
      entered_value: 100,
      entered_unit: "kg",
      rpe: 8,
      completed: true,
      measure: "reps",
    });
  });

  it("keeps what was typed in pounds and stores the kilograms with three decimals", () => {
    const built = buildSetRecord(input({ weight: { value: 135, unit: "lb" } }), { weightKg: 20 }, 2);
    if (!built.ok) throw new Error("expected a record");
    expect(built.record.load_kg).toBe(61.235);
    expect(built.record.entered_value).toBe(135);
    expect(built.record.entered_unit).toBe("lb");
    expect(built.record.bar_kg).toBe(20.412);
    expect(built.platesPerSideKg).toBeCloseTo(20.4115, 3);
  });

  it("plates only adds the bar: 80 kg of plates on the 20 kg bar stores 100 kg", () => {
    const built = buildSetRecord(input({ weight: { value: 80, unit: "kg" }, weightMode: "plates" }), { weightKg: 20 }, 1);
    if (!built.ok) throw new Error("expected a record");
    expect(built.record).toMatchObject({ load_kg: 100, bar_kg: 20, entered_value: 100, entered_unit: "kg" });
    expect(built.platesPerSideKg).toBe(40);
  });

  it("plates only in pounds stores the exact conversion of the nominal 45 lb bar and a typed total of 135 lb", () => {
    const built = buildSetRecord(input({ weight: { value: 90, unit: "lb" }, weightMode: "plates" }), { weightKg: 20 }, 1);
    if (!built.ok) throw new Error("expected a record");
    expect(built.record).toMatchObject({ load_kg: 61.235, bar_kg: 20.412, entered_value: 135, entered_unit: "lb" });
  });

  it("plates only with no bar is the same as a total", () => {
    const built = buildSetRecord(input({ barId: null, weight: { value: 24, unit: "kg" }, weightMode: "plates" }), null, 1);
    if (!built.ok) throw new Error("expected a record");
    expect(built.record).toMatchObject({ load_kg: 24, bar_kg: 0, bar_id: null, entered_value: 24 });
  });

  it("plates only is refused when the total passes 2000 kg", () => {
    expect(buildSetRecord(input({ weight: { value: 1990, unit: "kg" }, weightMode: "plates" }), { weightKg: 20 }, 1)).toEqual({ ok: false, error: "invalid_weight" });
  });

  it("uses a bar of zero and no plates for dumbbells and machines", () => {
    const built = buildSetRecord(input({ barId: null, weight: { value: 24, unit: "kg" } }), null, 1);
    if (!built.ok) throw new Error("expected a record");
    expect(built.record.bar_id).toBeNull();
    expect(built.record.bar_kg).toBe(0);
    expect(built.platesPerSideKg).toBeNull();
  });

  it("supports a heavier trap bar", () => {
    const built = buildSetRecord(input({ weight: { value: 140, unit: "kg" } }), { weightKg: 27.5 }, 1);
    expect(built).toMatchObject({ ok: true, platesPerSideKg: 56.25 });
  });

  it("rejects a total lighter than the bar", () => {
    expect(buildSetRecord(input({ weight: { value: 15, unit: "kg" } }), { weightKg: 20 }, 1)).toEqual({
      ok: false,
      error: "weight_below_bar",
    });
    expect(buildSetRecord(input({ weight: { value: 40, unit: "lb" } }), { weightKg: 20 }, 1).ok).toBe(false);
  });

  it("rejects a weight that rounds to zero kilograms, with or without a bar", () => {
    expect(buildSetRecord(input({ barId: null, weight: { value: 0.0001, unit: "kg" } }), null, 1)).toEqual({
      ok: false,
      error: "invalid_weight",
    });
    expect(buildSetRecord(input({ barId: null, weight: { value: 0.0004, unit: "lb" } }), null, 1)).toEqual({
      ok: false,
      error: "invalid_weight",
    });
    expect(buildSetRecord(input({ weight: { value: 0.0001, unit: "kg" } }), { weightKg: 20 }, 1).ok).toBe(false);
  });

  it("accepts the smallest weight that is stored as more than zero", () => {
    const built = buildSetRecord(input({ barId: null, weight: { value: 0.001, unit: "kg" } }), null, 1);
    expect(built.ok).toBe(true);
  });

  it("accepts exactly the bar with no plates", () => {
    expect(buildSetRecord(input({ weight: { value: 20, unit: "kg" } }), { weightKg: 20 }, 1)).toMatchObject({
      ok: true,
      platesPerSideKg: 0,
    });
  });

  it("never carries a bar id when there is no bar, even if the browser sent one", () => {
    const built = buildSetRecord(input({ barId: ids.bar }), null, 1);
    if (!built.ok) throw new Error("expected a record");
    expect(built.record.bar_id).toBeNull();
  });

  it("writes the measure of a free set too, and no link", () => {
    const built = buildSetRecord(input({ measure: "seconds", reps: 300 }), null, 1);
    if (!built.ok) throw new Error("expected a record");
    expect(built.record.measure).toBe("seconds");
    expect(built.record).not.toHaveProperty("workout_exercise_id");
    const reps = buildSetRecord(input(), null, 1);
    if (!reps.ok) throw new Error("expected a record");
    expect(reps.record.measure).toBe("reps");
  });

  it("writes the link only for a linked set", () => {
    const line = "00000000-0000-4000-8000-000000000009";
    const built = buildSetRecord(input({ workoutExerciseId: line, measure: "seconds", reps: 45 }), { weightKg: 20 }, 1);
    if (!built.ok) throw new Error("expected a record");
    expect(built.record).toMatchObject({ workout_exercise_id: line, measure: "seconds", reps: 45 });
  });

  it("stores a bodyweight set without load, bar or typed weight", () => {
    const built = buildSetRecord(input({ weight: null, barId: ids.bar }), { weightKg: 20 }, 1);
    if (!built.ok) throw new Error("expected a record");
    expect(built.record).toMatchObject({ load_kg: null, bar_id: null, bar_kg: null, entered_value: null, entered_unit: null });
  });

  it("keeps the time of a long run with its distance", () => {
    const run = input({ reps: 5200, measure: "meters", durationSeconds: 1745, weight: null, barId: null });
    expect(setInputSchema.safeParse(run).success).toBe(true);
    const built = buildSetRecord(run, null, 1);
    expect(built.ok && built.record).toMatchObject({ reps: 5200, duration_seconds: 1745, measure: "meters" });
    expect([formatDuration(1745), formatDuration(5), formatDuration(3723)]).toEqual(["29:05", "0:05", "1:02:03"]);
  });

  it("only writes the columns of the set and never an owner", () => {
    const built = buildSetRecord(input(), { weightKg: 20 }, 1);
    if (!built.ok) throw new Error("expected a record");
    expect(Object.keys(built.record).sort()).toEqual(
      [
        "workout_log_id", "exercise_id", "set_number", "reps", "load_kg", "bar_id", "bar_kg",
        "entered_value", "entered_unit", "rpe", "completed", "measure",
      ].sort(),
    );
  });
});

describe("dayInTimeZone", () => {
  const lateNightInMadrid = new Date("2026-11-04T23:30:00+01:00");

  it("uses the day of the person, not the day in UTC", () => {
    expect(dayInTimeZone("Europe/Madrid", lateNightInMadrid)).toBe("2026-11-04");
    expect(dayInTimeZone("Pacific/Auckland", lateNightInMadrid)).toBe("2026-11-05");
    expect(dayInTimeZone("America/Mexico_City", lateNightInMadrid)).toBe("2026-11-04");
  });

  it("formats with zero padded month and day", () => {
    expect(dayInTimeZone("UTC", new Date("2026-01-05T10:00:00Z"))).toBe("2026-01-05");
  });
});
