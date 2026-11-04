import { z } from "zod";
import { loadAtPercent } from "./strength";
import type { WeightUnit } from "./weight";
import { fromKg, roundTo } from "./weight";

// A training program: phases, weeks, sessions, sections and prescribed exercises. This is what is PRESCRIBED.
// What the person actually did lives in the workout log and is never mixed with it.

export const programTemplateIds = ["full_body_3", "blank"] as const;
export const programTemplateSchema = z.enum(programTemplateIds);
export type ProgramTemplateId = z.infer<typeof programTemplateSchema>;

export const PROGRAM_NAME_MAX = 120;
export const PROGRAM_GOAL_MAX = 500;

export const programInputSchema = z.object({
  name: z.string().trim().min(1).max(PROGRAM_NAME_MAX),
  goal: z
    .string()
    .trim()
    .max(PROGRAM_GOAL_MAX)
    .nullish()
    .transform((value) => (value ? value : null)),
  template: programTemplateSchema,
});
export type ProgramInput = z.infer<typeof programInputSchema>;

export const prescriptionMeasures = ["reps", "seconds", "meters"] as const;
export type PrescriptionMeasure = (typeof prescriptionMeasures)[number];
export const loadRules = ["total", "per_dumbbell", "combined", "added_to_bodyweight", "sled"] as const;
export type LoadRule = (typeof loadRules)[number];
export const phaseKinds = ["strength", "deload", "power", "peak", "test", "holiday", "custom"] as const;
export type PhaseKind = (typeof phaseKinds)[number];
export const sectionKinds = ["warmup", "plyometric", "strength", "core", "sprint", "neck", "mobility"] as const;
export type SectionKind = (typeof sectionKinds)[number];
export const workoutKinds = ["gym", "run", "rest", "mobility"] as const;
export type WorkoutKind = (typeof workoutKinds)[number];

export type PlannedExercise = {
  slug: string;
  position: number;
  sets: number;
  repsMin: number;
  repsMax: number;
  loadType: "percent_1rm" | "fixed_kg" | "bodyweight" | "rpe";
  percent1rm: number | null;
  fixedKg: number | null;
  targetRpe: number | null;
  restSeconds: number;
  // What reps count, per side and how the load is read. Missing keeps the database defaults (reps, both sides, total)
  measure?: PrescriptionMeasure;
  perSide?: boolean;
  loadRule?: LoadRule;
};

export type PlannedSection = {
  position: number;
  label: string;
  kind: SectionKind;
  durationMinutes: number | null;
  exercises: PlannedExercise[];
};

export type PlannedWorkout = {
  weekday: number;
  title: string;
  kind: WorkoutKind;
  sections: PlannedSection[];
};

export type PlannedWeek = {
  weekNumber: number;
  phaseIndex: number;
  notes: string | null;
  // Core work level of the week, 1 to 10. Missing means the program does not use it
  coreLevel?: number | null;
  workouts: PlannedWorkout[];
};

export type ProgramPlan = {
  phases: { name: string; kind: PhaseKind; firstWeek: number; lastWeek: number }[];
  weeks: PlannedWeek[];
};

type Locale = "es" | "en";

const text = {
  es: {
    build: "Fuerza",
    deload: "Descarga",
    warmup: "Calentamiento",
    main: "Trabajo principal",
    accessory: "Accesorios",
    sessionA: "Sesión A: pierna y empuje",
    sessionB: "Sesión B: cadena posterior y jalón",
    sessionC: "Sesión C: pierna y torso",
    deloadNote: "Semana de descarga: menos peso, mismo movimiento",
  },
  en: {
    build: "Strength",
    deload: "Deload",
    warmup: "Warm up",
    main: "Main work",
    accessory: "Accessories",
    sessionA: "Session A: legs and push",
    sessionB: "Session B: posterior chain and pull",
    sessionC: "Session C: legs and upper body",
    deloadNote: "Deload week: lighter loads, same movement",
  },
} as const;

const percent = (slug: string, sets: number, reps: [number, number], pct: number, rest: number): Omit<PlannedExercise, "position"> => ({
  slug,
  sets,
  repsMin: reps[0],
  repsMax: reps[1],
  loadType: "percent_1rm",
  percent1rm: pct,
  fixedKg: null,
  targetRpe: null,
  restSeconds: rest,
});

const effort = (slug: string, sets: number, reps: [number, number], rpe: number, rest: number): Omit<PlannedExercise, "position"> => ({
  slug,
  sets,
  repsMin: reps[0],
  repsMax: reps[1],
  loadType: "rpe",
  percent1rm: null,
  fixedKg: null,
  targetRpe: rpe,
  restSeconds: rest,
});

const bodyweight = (slug: string, sets: number, reps: [number, number], rest: number): Omit<PlannedExercise, "position"> => ({
  slug,
  sets,
  repsMin: reps[0],
  repsMax: reps[1],
  loadType: "bodyweight",
  percent1rm: null,
  fixedKg: null,
  targetRpe: null,
  restSeconds: rest,
});

function ordered(lines: Omit<PlannedExercise, "position">[]): PlannedExercise[] {
  return lines.map((line, index) => ({ ...line, position: index + 1 }));
}

// Slugs of the public exercise library, see the seed migration. The percent of the main lifts goes up for three
// weeks and drops in the fourth. The accessories work by effort, so they need no maximum.
const percentByWeek = [70, 75, 80, 60] as const;

/**
 * A generic four week program, three sessions a week. It is a starting point, not a prescription for a person:
 * the loads follow from the one rep max of the person, and without one only the percent is shown.
 */
export function buildProgramPlan(template: ProgramTemplateId, locale: Locale): ProgramPlan {
  if (template === "blank") return { phases: [], weeks: [] };
  const t = text[locale];

  const weeks: PlannedWeek[] = percentByWeek.map((pct, index) => {
    const weekNumber = index + 1;
    const deload = weekNumber === 4;
    const sets = deload ? 3 : 4;
    const main = (lines: Omit<PlannedExercise, "position">[], accessories: Omit<PlannedExercise, "position">[]): PlannedSection[] => [
      { position: 1, label: t.warmup, kind: "warmup", durationMinutes: 10, exercises: [] },
      { position: 2, label: t.main, kind: "strength", durationMinutes: 40, exercises: ordered(lines) },
      { position: 3, label: t.accessory, kind: "strength", durationMinutes: 20, exercises: ordered(accessories) },
    ];
    return {
      weekNumber,
      phaseIndex: deload ? 1 : 0,
      notes: deload ? t.deloadNote : null,
      workouts: [
        {
          weekday: 1,
          title: t.sessionA,
          kind: "gym",
          sections: main(
            [percent("back-squat", sets, [5, 5], pct, 180), percent("bench-press", sets, [5, 5], pct, 150)],
            [effort("barbell-row", 3, [8, 10], 8, 90), effort("dumbbell-curl", 2, [10, 12], 8, 60)],
          ),
        },
        {
          weekday: 3,
          title: t.sessionB,
          kind: "gym",
          sections: main(
            [percent("deadlift", sets, [4, 4], pct, 180), percent("overhead-press", sets, [5, 5], pct, 120)],
            [effort("lat-pulldown", 3, [8, 12], 8, 90), effort("leg-curl", 3, [10, 12], 8, 60)],
          ),
        },
        {
          weekday: 5,
          title: t.sessionC,
          kind: "gym",
          sections: main(
            [percent("front-squat", sets, [5, 5], pct - 5, 150), percent("incline-bench-press", sets, [6, 6], pct - 5, 120)],
            [bodyweight("pull-up", 3, [5, 8], 120), effort("romanian-deadlift", 3, [8, 10], 7, 90)],
          ),
        },
      ],
    };
  });

  return {
    phases: [
      { name: t.build, kind: "strength", firstWeek: 1, lastWeek: 3 },
      { name: t.deload, kind: "deload", firstWeek: 4, lastWeek: 4 },
    ],
    weeks,
  };
}

/** Every exercise slug a plan needs, without repeats, to look them up in the library in one query. */
export function planSlugs(plan: ProgramPlan): string[] {
  const slugs = new Set<string>();
  for (const week of plan.weeks) {
    for (const workout of week.workouts) {
      for (const section of workout.sections) {
        for (const exercise of section.exercises) slugs.add(exercise.slug);
      }
    }
  }
  return [...slugs];
}

export type PrescribedLine = {
  load_type: PlannedExercise["loadType"];
  percent_1rm: number | null;
  fixed_kg: number | null;
};

/**
 * The load of a prescription line in kilograms, or null when it cannot be told: a percent needs a one rep max,
 * and an effort or bodyweight line has no fixed load. Percent loads are rounded to the plates of the unit.
 */
export function prescribedLoadKg(line: PrescribedLine, oneRepMaxKg: number | null, unit: WeightUnit): number | null {
  if (line.load_type === "fixed_kg") return line.fixed_kg;
  // A percent outside 0 to 120 cannot become a load. The database refuses it, and this keeps old rows from breaking a page
  if (line.load_type === "percent_1rm" && line.percent_1rm !== null && line.percent_1rm > 0 && line.percent_1rm <= 120 && oneRepMaxKg !== null && oneRepMaxKg > 0) {
    return loadAtPercent(oneRepMaxKg, line.percent_1rm, unit);
  }
  return null;
}

/** The load of a line in the unit of the person, ready to format, or null. */
export function prescribedLoadInUnit(line: PrescribedLine, oneRepMaxKg: number | null, unit: WeightUnit): number | null {
  const kg = prescribedLoadKg(line, oneRepMaxKg, unit);
  return kg === null ? null : roundTo(fromKg(kg, unit), 0.01);
}

/**
 * The plan in the shape the database function `create_program` reads, with the id of each library exercise.
 * It throws when an exercise is missing, a program must not be created without one of its lines.
 */
export function programPlanPayload(plan: ProgramPlan, exerciseIds: ReadonlyMap<string, string>) {
  return {
    phases: plan.phases.map((phase) => ({ name: phase.name, kind: phase.kind, first_week: phase.firstWeek, last_week: phase.lastWeek })),
    weeks: plan.weeks.map((week) => ({
      week_number: week.weekNumber,
      phase_index: plan.phases.length > 0 ? week.phaseIndex : null,
      notes: week.notes,
      ...(week.coreLevel != null ? { core_level: week.coreLevel } : {}),
      workouts: week.workouts.map((workout) => ({
        weekday: workout.weekday,
        title: workout.title,
        kind: workout.kind,
        sections: workout.sections.map((section) => ({
          position: section.position,
          label: section.label,
          kind: section.kind,
          duration_minutes: section.durationMinutes,
          exercises: section.exercises.map((line) => {
            const exerciseId = exerciseIds.get(line.slug);
            if (!exerciseId) throw new Error(`missing exercise ${line.slug}`);
            return {
              exercise_id: exerciseId,
              position: line.position,
              sets: line.sets,
              reps_min: line.repsMin,
              reps_max: line.repsMax,
              load_type: line.loadType,
              percent_1rm: line.percent1rm,
              fixed_kg: line.fixedKg,
              target_rpe: line.targetRpe,
              rest_seconds: line.restSeconds,
              ...(line.measure !== undefined ? { measure: line.measure } : {}),
              ...(line.perSide !== undefined ? { per_side: line.perSide } : {}),
              ...(line.loadRule !== undefined ? { load_rule: line.loadRule } : {}),
            };
          }),
        })),
      })),
    })),
  };
}
