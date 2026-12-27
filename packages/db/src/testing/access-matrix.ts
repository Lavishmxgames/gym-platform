// The classification of every table of the schema public, shared by rls-matrix.test.ts (reads) and rls-writes.test.ts (writes).

export type Scope = "training" | "body_metrics" | "health_samples";
// The scopes a link can hold. The enum also has `nutrition`, which a check constraint keeps out of every link
export const SCOPES: Scope[] = ["training", "body_metrics", "health_samples"];

export type Rule =
  | { rule: "owner" } // only the owner reads the rows
  | { rule: "coach"; scope: Scope } // the owner, and a coach with an accepted link that has this scope
  | { rule: "profile" } // the owner, and a coach with an accepted link that has any scope
  | { rule: "closed" } // no API role has any privilege on the table
  | { rule: "links" } // the two people of a link and an admin
  | { rule: "admin" }; // admins only

export type Entry = Rule & ({ health: true } | { health: false; why: string; allowColumns?: string[] });

// Rows that everybody may read (the public exercise library) are not compared: the sets hold only the rows the people added
export const MATRIX: Record<string, Entry> = {
  // Health data
  body_metrics: { rule: "coach", scope: "body_metrics", health: true },
  check_in_discomforts: { rule: "owner", health: true },
  daily_check_ins: { rule: "owner", health: true },
  food_logs: { rule: "owner", health: true },
  food_portions: { rule: "owner", health: true },
  foods: { rule: "owner", health: true }, // a person reads only the foods they created
  goals: { rule: "coach", scope: "training", health: true },
  health_samples: { rule: "coach", scope: "health_samples", health: true },
  meal_plan_items: { rule: "owner", health: true },
  meal_plans: { rule: "owner", health: true },
  nutrition_preferences: { rule: "owner", health: true },
  nutrition_targets: { rule: "owner", health: true },
  one_rep_maxes: { rule: "coach", scope: "training", health: true },
  plan_revisions: { rule: "coach", scope: "training", health: true },
  profiles: { rule: "profile", health: true }, // the own profile; the profile of another person only for a coach with an accepted link
  program_phases: { rule: "coach", scope: "training", health: true },
  program_weeks: { rule: "coach", scope: "training", health: true },
  programs: { rule: "coach", scope: "training", health: true },
  run_logs: { rule: "coach", scope: "training", health: true },
  run_plans: { rule: "coach", scope: "training", health: true },
  set_logs: { rule: "coach", scope: "training", health: true },
  test_results: { rule: "coach", scope: "training", health: true },
  water_logs: { rule: "owner", health: true },
  workout_exercises: { rule: "coach", scope: "training", health: true },
  workout_log_prescriptions: { rule: "owner", health: true },
  workout_logs: { rule: "coach", scope: "training", health: true },
  workout_sections: { rule: "coach", scope: "training", health: true },
  workouts: { rule: "coach", scope: "training", health: true },
  // Not health data, still personal: they follow the same matrix
  auth_attempts: { rule: "closed", health: false, why: "counters of failed password checks, reached only through definer functions" },
  known_devices: { rule: "closed", health: false, why: "salted hashes of browser families, only through register_device" },
  device_secrets: { rule: "closed", health: false, why: "per person salt and last notice time, only through register_device" },
  write_throttle: { rule: "closed", health: false, why: "per person write counters (migration 0050), reached only by the trigger function app.limit_write_rate" },
  auth_throttle: { rule: "closed", health: false, why: "hashed keys and failure counters of sign in, reached only through definer functions" },
  bars: { rule: "owner", health: false, why: "names and weights of the bars of a person, equipment and no body value", allowColumns: ["weight_kg"] },
  coach_clients: { rule: "links", health: false, why: "who coaches whom and the scopes granted, no health value" },
  erasure_tombstones: { rule: "admin", health: false, why: "opaque id and date of an erased account, no name, email or health value" },
  exercise_translations: { rule: "owner", health: false, why: "names of the exercises a person created, public ones are not compared" },
  exercises: {
    rule: "owner",
    health: false,
    why: "exercises a person created, public ones are not compared",
    allowColumns: ["default_load_rule"], // how a lift is loaded, a setting of the exercise and not a value of a person
  },
  role_audit: { rule: "admin", health: false, why: "log of role changes, no health value" },
};
