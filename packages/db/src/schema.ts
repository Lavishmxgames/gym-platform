import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  char,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { authUsers } from "drizzle-orm/supabase";

// ---------- helpers ----------

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const kg = (name: string) => numeric(name, { precision: 7, scale: 3, mode: "number" });
/** Free text and json get a size limit in the database too, the API can be called without our app */
const maxChars = (name: string, column: AnyPgColumn, limit: number) =>
  check(name, sql`${column} IS NULL OR char_length(${column}) <= ${sql.raw(String(limit))}`);
const maxBytes = (name: string, column: AnyPgColumn, limit: number) =>
  check(name, sql`${column} IS NULL OR pg_column_size(${column}) <= ${sql.raw(String(limit))}`);
const grams = (name: string) => numeric(name, { precision: 8, scale: 2, mode: "number" });

// ---------- enums ----------

export const roleEnum = pgEnum("role", ["user", "coach", "admin"]);
export const localeEnum = pgEnum("locale", ["es", "en"]);
export const weightUnitEnum = pgEnum("weight_unit", ["kg", "lb"]);
export const distanceUnitEnum = pgEnum("distance_unit", ["km", "mi"]);
export const coachLinkStatusEnum = pgEnum("coach_link_status", ["pending", "accepted", "revoked"]);
export const coachScopeEnum = pgEnum("coach_scope", [
  "training",
  "nutrition",
  "body_metrics",
  "health_samples",
]);
export const exerciseCategoryEnum = pgEnum("exercise_category", [
  "strength",
  "plyometric",
  "sprint",
  "core",
  "mobility",
  "neck",
  "conditioning",
]);
export const programStatusEnum = pgEnum("program_status", ["draft", "active", "finished"]);
export const programOriginEnum = pgEnum("program_origin", ["manual", "coach", "ai"]);
export const phaseKindEnum = pgEnum("phase_kind", [
  "strength",
  "deload",
  "power",
  "peak",
  "test",
  "holiday",
  "custom",
]);
export const workoutKindEnum = pgEnum("workout_kind", ["gym", "run", "rest", "mobility"]);
export const sectionKindEnum = pgEnum("section_kind", [
  "warmup",
  "plyometric",
  "strength",
  "core",
  "sprint",
  "neck",
  "mobility",
]);
export const loadTypeEnum = pgEnum("load_type", ["percent_1rm", "fixed_kg", "bodyweight", "rpe"]);
export const measureEnum = pgEnum("prescription_measure", ["reps", "seconds", "meters"]);
export const loadRuleEnum = pgEnum("load_rule", ["total", "per_dumbbell", "combined", "added_to_bodyweight", "sled"]);
export const runZoneEnum = pgEnum("run_zone", ["z1", "z2", "z3"]);
export const runKindEnum = pgEnum("run_kind", ["walk", "easy", "long", "intervals"]);
export const oneRepMaxSourceEnum = pgEnum("one_rep_max_source", ["test", "estimated", "manual"]);
export const testStageEnum = pgEnum("test_stage", ["start", "end", "other"]);
export const mealEnum = pgEnum("meal", ["breakfast", "lunch", "dinner", "snack"]);
export const foodSourceEnum = pgEnum("food_source", ["open_food_facts", "usda", "custom"]);
// The old type is used by no column after migration 0038 (a type cannot lose values), nutrition_targets.source uses the new one
export const nutritionSourceEnum = pgEnum("nutrition_source", ["manual", "coach", "ai"]);
export const nutritionTargetSourceEnum = pgEnum("nutrition_target_source", ["manual", "import"]);
export const foodEnteredUnitEnum = pgEnum("food_entered_unit", ["g", "ml", "oz", "fl_oz", "cup_liquid", "portion"]);
// Created in migration 0039, in the same file that uses it (drizzle migrate() runs all pending migrations in ONE transaction: no ALTER TYPE ADD VALUE)
export const mealPlanSourceEnum = pgEnum("meal_plan_source", ["manual", "import"]);
export const planRevisionStatusEnum = pgEnum("plan_revision_status", [
  "proposed",
  "accepted",
  "rejected",
]);
export const healthSourceEnum = pgEnum("health_source", ["apple_health", "health_connect"]);
export const dataSourceEnum = pgEnum("data_source", ["manual", "health"]);
export const discomfortZoneEnum = pgEnum("discomfort_zone", [
  "neck",
  "shoulder",
  "elbow",
  "wrist",
  "upper_back",
  "lower_back",
  "hip",
  "knee",
  "ankle",
  "foot",
  "other",
]);

// ---------- identity and access ----------

export const profiles = pgTable("profiles", {
  id: uuid("id")
    .primaryKey()
    .references(() => authUsers.id, { onDelete: "cascade" }),
  role: roleEnum("role").notNull().default("user"),
  displayName: text("display_name"),
  locale: localeEnum("locale").notNull().default("es"),
  weightUnit: weightUnitEnum("weight_unit").notNull().default("kg"),
  distanceUnit: distanceUnitEnum("distance_unit").notNull().default("km"),
  heightCm: numeric("height_cm", { precision: 5, scale: 1, mode: "number" }),
  birthDate: date("birth_date"),
  sex: text("sex"),
  timezone: text("timezone").notNull().default("UTC"),
  // The person chose not to see their weight on the dashboard or be reminded of it (migration 0028, ADR 0017). Display only
  hideWeight: boolean("hide_weight").notNull().default(false),
  // Privacy consent given at sign up. Written only by app.handle_new_user (migration 0023), no column grant to the API
  privacyConsentAt: timestamp("privacy_consent_at", { withTimezone: true }),
  privacyNoticeVersion: text("privacy_notice_version"),
  createdAt: createdAt(),
}, (t) => [
    maxChars("profiles_display_name_len", t.displayName, 80),
    maxChars("profiles_sex_len", t.sex, 20),
    maxChars("profiles_timezone_len", t.timezone, 64),
    check("profiles_privacy_consent_pair", sql`(${t.privacyConsentAt} IS NULL) = (${t.privacyNoticeVersion} IS NULL)`),
    check("profiles_privacy_notice_version_format", sql`${t.privacyNoticeVersion} IS NULL OR ${t.privacyNoticeVersion} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
  ]);

export const coachClients = pgTable(
  "coach_clients",
  {
    id: id(),
    coachId: uuid("coach_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    clientId: uuid("client_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    status: coachLinkStatusEnum("status").notNull().default("pending"),
    scopes: coachScopeEnum("scopes").array().notNull().default(sql`'{}'`),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
  },
  (t) => [
    unique("coach_clients_pair").on(t.coachId, t.clientId),
    index("coach_clients_client").on(t.clientId),
    // The person writes the scopes, so the list cannot grow without limit
    check("coach_clients_scopes_count", sql`cardinality(${t.scopes}) <= 10`),
    // Nutrition is owner only (ADR 0029 and 0030): the scope cannot be granted any more
    check("coach_clients_no_nutrition_scope", sql`array_position(${t.scopes}, 'nutrition') IS NULL`),
  ],
);

// ---------- exercise library ----------

export const bars = pgTable(
  "bars",
  {
    id: id(),
    userId: uuid("user_id").references(() => profiles.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    weightKg: kg("weight_kg").notNull(),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  // System bars have no owner, a name identifies each one so the seed can be run again safely
  (t) => [
    maxChars("bars_name_len", t.name, 80),
    maxChars("bars_notes_len", t.notes, 500),
    uniqueIndex("bars_system_name").on(t.name).where(sql`${t.userId} IS NULL`),
    check("bars_weight_range", sql`${t.weightKg} > 0 AND ${t.weightKg} <= 100`),
  ],
);

// Public exercises have no owner. Private ones belong to a person and go away with the account.
export const exercises = pgTable(
  "exercises",
  {
    id: id(),
    slug: text("slug").notNull(),
    category: exerciseCategoryEnum("category").notNull(),
    primaryMuscles: text("primary_muscles").array().notNull().default(sql`'{}'`),
    equipment: text("equipment"),
    // Starting values for a prescription line or a free set of this exercise (issue 143, ADR 0028). Null means no opinion. They are
    // defaults only: what a person types or a prescription says always wins, and nothing already stored is read from them
    defaultMeasure: measureEnum("default_measure"),
    defaultLoadRule: loadRuleEnum("default_load_rule"),
    defaultBarId: uuid("default_bar_id").references(() => bars.id, { onDelete: "set null" }),
    animationPath: text("animation_path"),
    isPublic: boolean("is_public").notNull().default(false),
    createdBy: uuid("created_by").references(() => profiles.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    maxChars("exercises_slug_len", t.slug, 80),
    check("exercises_muscles_count", sql`cardinality(${t.primaryMuscles}) <= 10`),
    check("exercises_muscles_length", sql`char_length(array_to_string(${t.primaryMuscles}, ',')) <= 400`),
    maxChars("exercises_equipment_len", t.equipment, 80),
    maxChars("exercises_animation_path_len", t.animationPath, 200),
    // A private slug never collides with someone else's, so it cannot be probed or squatted
    unique("exercises_slug_per_owner").on(t.createdBy, t.slug),
    uniqueIndex("exercises_slug_public").on(t.slug).where(sql`${t.isPublic}`),
  ],
);

export const exerciseTranslations = pgTable(
  "exercise_translations",
  {
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    locale: localeEnum("locale").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    cues: text("cues"),
  },
  (t) => [
    maxChars("exercise_translations_name_len", t.name, 120),
    maxChars("exercise_translations_description_len", t.description, 2000),
    maxChars("exercise_translations_cues_len", t.cues, 2000),
    unique("exercise_translations_unique").on(t.exerciseId, t.locale)],
);

// ---------- prescribed ----------

export const programs = pgTable(
  "programs",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    // Deleting a coach must never delete the programs of their clients
    createdBy: uuid("created_by").references(() => profiles.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    goal: text("goal"),
    startsOn: date("starts_on"),
    endsOn: date("ends_on"),
    status: programStatusEnum("status").notNull().default("draft"),
    origin: programOriginEnum("origin").notNull().default("manual"),
    createdAt: createdAt(),
  },
  (t) => [
    maxChars("programs_name_len", t.name, 120),
    maxChars("programs_goal_len", t.goal, 500),
    index("programs_user").on(t.userId),
    // One active program per person, enforced here and not only in the app (issue 128, ADR 0015)
    uniqueIndex("programs_one_active_per_user").on(t.userId).where(sql`${t.status} = 'active'`)],
);

export const programPhases = pgTable("program_phases", {
  id: id(),
  programId: uuid("program_id")
    .notNull()
    .references(() => programs.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  kind: phaseKindEnum("kind").notNull(),
  firstWeek: smallint("first_week").notNull(),
  lastWeek: smallint("last_week").notNull(),
}, (t) => [
    maxChars("program_phases_name_len", t.name, 120),
  ]);

export const programWeeks = pgTable(
  "program_weeks",
  {
    id: id(),
    programId: uuid("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    phaseId: uuid("phase_id").references(() => programPhases.id, { onDelete: "set null" }),
    weekNumber: smallint("week_number").notNull(),
    startsOn: date("starts_on"),
    targetRunKm: numeric("target_run_km", { precision: 5, scale: 1, mode: "number" }),
    // Core work level of the week, 1 (lightest) to 10, null when the program does not use it
    coreLevel: smallint("core_level"),
    notes: text("notes"),
    // Free label of the week as the person writes it, for example the dates "2-8 nov" (issue 140, ADR 0016)
    label: text("label"),
  },
  (t) => [
    maxChars("program_weeks_notes_len", t.notes, 1000),
    maxChars("program_weeks_label_len", t.label, 60),
    check("program_weeks_core_level_range", sql`${t.coreLevel} IS NULL OR ${t.coreLevel} BETWEEN 1 AND 10`),
    check("program_weeks_run_km_range", sql`${t.targetRunKm} IS NULL OR (${t.targetRunKm} >= 0 AND ${t.targetRunKm} <= 500)`),
    check("program_weeks_number_range", sql`${t.weekNumber} BETWEEN 1 AND 60`),
    unique("program_weeks_unique").on(t.programId, t.weekNumber)],
);

export const workouts = pgTable("workouts", {
  id: id(),
  programWeekId: uuid("program_week_id")
    .notNull()
    .references(() => programWeeks.id, { onDelete: "cascade" }),
  weekday: smallint("weekday").notNull(),
  title: text("title").notNull(),
  kind: workoutKindEnum("kind").notNull().default("gym"),
}, (t) => [
    maxChars("workouts_title_len", t.title, 120),
    check("workouts_weekday_range", sql`${t.weekday} BETWEEN 1 AND 7`),
  ]);

export const workoutSections = pgTable("workout_sections", {
  id: id(),
  workoutId: uuid("workout_id")
    .notNull()
    .references(() => workouts.id, { onDelete: "cascade" }),
  position: smallint("position").notNull(),
  label: text("label").notNull(),
  kind: sectionKindEnum("kind").notNull(),
  durationMinutes: smallint("duration_minutes"),
}, (t) => [
    maxChars("workout_sections_label_len", t.label, 120),
  ]);

export const workoutExercises = pgTable("workout_exercises", {
  id: id(),
  sectionId: uuid("section_id")
    .notNull()
    .references(() => workoutSections.id, { onDelete: "cascade" }),
  // A prescription line goes away with the exercise it uses, so a coach can delete their account
  exerciseId: uuid("exercise_id")
    .notNull()
    .references(() => exercises.id, { onDelete: "cascade" }),
  position: smallint("position").notNull(),
  sets: smallint("sets"),
  repsMin: smallint("reps_min"),
  repsMax: smallint("reps_max"),
  // What reps_min and reps_max count: repetitions, seconds or meters
  measure: measureEnum("measure").notNull().default("reps"),
  // The prescription is for each side, for example a split squat or a one arm row
  perSide: boolean("per_side").notNull().default(false),
  // How the load is read: total, for each dumbbell, both dumbbells added (farmer walk), added to body weight, or sled load
  loadRule: loadRuleEnum("load_rule").notNull().default("total"),
  loadType: loadTypeEnum("load_type").notNull().default("bodyweight"),
  percent1rm: numeric("percent_1rm", { precision: 5, scale: 2, mode: "number" }),
  fixedKg: kg("fixed_kg"),
  targetRpe: numeric("target_rpe", { precision: 3, scale: 1, mode: "number" }),
  restSeconds: smallint("rest_seconds"),
  tempo: text("tempo"),
  notes: text("notes"),
  // Free text prescription for lines that are not sets of reps, for example "10 min" or "6 x 40 m @ 130 kg" (issue 140, ADR 0016)
  prescriptionText: text("prescription_text"),
  // How the amount is read, for example "each leg" or "rest 2-3 min"
  unitText: text("unit_text"),
  // The equipment the line is done with, as the person wrote it, for example "hex bar"
  equipment: text("equipment"),
  // Weight of the bar when the load is the total weight with the bar, for example a hex bar of 27.5 kg
  barKg: numeric("bar_kg", { precision: 5, scale: 2, mode: "number" }),
  // Group of exercises done back to back (superset, issue 146, ADR 0022). All four are null on a line that is not in a group.
  // The label (A to Z) names the group inside its section, the position (1 to 10) numbers the line inside it (A1, A2),
  // the rounds are the sets the group shares and the rest is the ONE rest after finishing a round. Rounds and rest are
  // repeated on every line of the group; a deferred trigger (app.check_exercise_group) keeps them equal at commit.
  groupLabel: char("group_label", { length: 1 }),
  groupPosition: smallint("group_position"),
  groupRounds: smallint("group_rounds"),
  groupRestSeconds: smallint("group_rest_seconds"),
}, (t) => [
    maxChars("workout_exercises_tempo_len", t.tempo, 20),
    check("workout_exercises_group_together", sql`(${t.groupLabel} IS NULL) = (${t.groupPosition} IS NULL) AND (${t.groupLabel} IS NULL) = (${t.groupRounds} IS NULL) AND (${t.groupLabel} IS NOT NULL OR ${t.groupRestSeconds} IS NULL)`),
    check("workout_exercises_group_label_letter", sql`${t.groupLabel} IS NULL OR ${t.groupLabel} ~ '^[A-Z]$'`),
    check("workout_exercises_group_position_range", sql`${t.groupPosition} IS NULL OR ${t.groupPosition} BETWEEN 1 AND 10`),
    check("workout_exercises_group_rounds_range", sql`${t.groupRounds} IS NULL OR ${t.groupRounds} BETWEEN 1 AND 100`),
    check("workout_exercises_group_rest_range", sql`${t.groupRestSeconds} IS NULL OR ${t.groupRestSeconds} BETWEEN 0 AND 7200`),
    // Sets equal the rounds of the group (a free text line has no sets), and the rest belongs to the group, not to the line
    check("workout_exercises_group_sets_match", sql`${t.groupLabel} IS NULL OR ((${t.sets} IS NULL OR ${t.sets} = ${t.groupRounds}) AND ${t.restSeconds} IS NULL)`),
    maxChars("workout_exercises_prescription_text_len", t.prescriptionText, 120),
    maxChars("workout_exercises_unit_text_len", t.unitText, 120),
    maxChars("workout_exercises_equipment_len", t.equipment, 80),
    check("workout_exercises_bar_kg_range", sql`${t.barKg} IS NULL OR (${t.barKg} > 0 AND ${t.barKg} <= 100)`),
    maxChars("workout_exercises_notes_len", t.notes, 500),
    // A percent of zero or above 120 cannot be turned into a load, the page would fail on it
    check("workout_exercises_percent_range", sql`${t.percent1rm} IS NULL OR (${t.percent1rm} > 0 AND ${t.percent1rm} <= 120)`),
    check("workout_exercises_sets_range", sql`${t.sets} IS NULL OR ${t.sets} BETWEEN 1 AND 100`),
    // The ceiling depends on the measure: 200 reps, eight hours, or 30 km (issue 193, ADR 0050)
    check("workout_exercises_reps_range", sql`(${t.repsMin} IS NULL OR ${t.repsMin} BETWEEN 1 AND (CASE ${t.measure} WHEN 'reps' THEN 200 WHEN 'seconds' THEN 28800 ELSE 30000 END)) AND (${t.repsMax} IS NULL OR ${t.repsMax} BETWEEN 1 AND (CASE ${t.measure} WHEN 'reps' THEN 200 WHEN 'seconds' THEN 28800 ELSE 30000 END)) AND (${t.repsMin} IS NULL OR ${t.repsMax} IS NULL OR ${t.repsMin} <= ${t.repsMax})`),
    check("workout_exercises_fixed_kg_range", sql`${t.fixedKg} IS NULL OR (${t.fixedKg} >= 0 AND ${t.fixedKg} <= 2000)`),
    check("workout_exercises_rpe_range", sql`${t.targetRpe} IS NULL OR ${t.targetRpe} BETWEEN 1 AND 10`),
    check("workout_exercises_rest_range", sql`${t.restSeconds} IS NULL OR ${t.restSeconds} BETWEEN 0 AND 7200`),
  ]);

export const runPlans = pgTable("run_plans", {
  workoutId: uuid("workout_id")
    .primaryKey()
    .references(() => workouts.id, { onDelete: "cascade" }),
  distanceKm: numeric("distance_km", { precision: 5, scale: 2, mode: "number" }),
  zone: runZoneEnum("zone"),
  kind: runKindEnum("kind").notNull().default("easy"),
});

export const oneRepMaxes = pgTable(
  "one_rep_maxes",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    valueKg: kg("value_kg").notNull(),
    enteredValue: kg("entered_value"),
    enteredUnit: weightUnitEnum("entered_unit"),
    barId: uuid("bar_id").references(() => bars.id, { onDelete: "set null" }),
    measuredOn: date("measured_on").notNull(),
    source: oneRepMaxSourceEnum("source").notNull().default("manual"),
    // Breaks the tie when two maximums of an exercise share a day: the one saved last is the current one
    createdAt: createdAt(),
    // The row this one replaces. The wrong row stays, the history keeps both and only the correction counts as the
    // current max. The foreign key (corrects_id, user_id, exercise_id) is written in the migration, drizzle cannot
    // express its ON DELETE SET NULL (corrects_id)
    correctsId: uuid("corrects_id"),
  },
  (t) => [
    index("one_rep_maxes_lookup").on(t.userId, t.exerciseId, t.measuredOn),
    // Target of the composite foreign key: a correction can only point to a row of the same person and exercise
    unique("one_rep_maxes_owner_exercise_key").on(t.id, t.userId, t.exerciseId),
    // A row is corrected once: the second correction of the same row is refused, so there is one current max.
    // Rows with no correction have NULL here and never collide. It starts with the columns of the foreign key, so it
    // also serves as its index
    unique("one_rep_maxes_corrected_once").on(t.correctsId, t.userId, t.exerciseId),
    check("one_rep_maxes_not_self", sql`${t.correctsId} IS NULL OR ${t.correctsId} <> ${t.id}`),
    check("one_rep_maxes_value_range", sql`${t.valueKg} > 0 AND ${t.valueKg} <= 2000`),
    check("one_rep_maxes_entered_positive", sql`${t.enteredValue} IS NULL OR ${t.enteredValue} > 0`),
    // A typed value and its unit come together, an estimate has neither
    check("one_rep_maxes_entered_pair", sql`(${t.enteredValue} IS NULL) = (${t.enteredUnit} IS NULL)`),
  ],
);

export const goals = pgTable("goals", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  programId: uuid("program_id").references(() => programs.id, { onDelete: "cascade" }),
  metric: text("metric").notNull(),
  baseline: numeric("baseline", { mode: "number" }),
  target: numeric("target", { mode: "number" }).notNull(),
  unit: text("unit").notNull(),
}, (t) => [
    maxChars("goals_metric_len", t.metric, 60),
    maxChars("goals_unit_len", t.unit, 20),
  ]);

export const testResults = pgTable("test_results", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  programId: uuid("program_id").references(() => programs.id, { onDelete: "cascade" }),
  metric: text("metric").notNull(),
  value: numeric("value", { mode: "number" }).notNull(),
  unit: text("unit").notNull(),
  measuredOn: date("measured_on").notNull(),
  stage: testStageEnum("stage").notNull().default("other"),
}, (t) => [
    maxChars("test_results_metric_len", t.metric, 60),
    maxChars("test_results_unit_len", t.unit, 20),
  ]);

// ---------- performed ----------

export const workoutLogs = pgTable(
  "workout_logs",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    workoutId: uuid("workout_id").references(() => workouts.id, { onDelete: "set null" }),
    performedOn: date("performed_on").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    perceivedEffort: smallint("perceived_effort"),
    notes: text("notes"),
  },
  (t) => [
    maxChars("workout_logs_notes_len", t.notes, 1000),
    index("workout_logs_user_date").on(t.userId, t.performedOn),
    // One open workout per person: two taps at the same moment cannot leave two open
    uniqueIndex("workout_logs_one_open").on(t.userId).where(sql`${t.endedAt} IS NULL`),
    check("workout_logs_effort_range", sql`${t.perceivedEffort} IS NULL OR (${t.perceivedEffort} BETWEEN 1 AND 10)`),
    check("workout_logs_end_after_start", sql`${t.endedAt} IS NULL OR ${t.startedAt} IS NULL OR ${t.endedAt} >= ${t.startedAt}`),
  ],
);

// The limits live in the database too, not only in the app: a person can call the API with their own token
export const setLogs = pgTable(
  "set_logs",
  {
    id: id(),
    workoutLogId: uuid("workout_log_id")
      .notNull()
      .references(() => workoutLogs.id, { onDelete: "cascade" }),
    workoutExerciseId: uuid("workout_exercise_id").references(() => workoutExercises.id, {
      onDelete: "set null",
    }),
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "no action" }),
    setNumber: smallint("set_number").notNull(),
    // What `reps` counts: repetitions, seconds or meters. A set linked to a prescription line must use its measure
    measure: measureEnum("measure").notNull().default("reps"),
    // How the load was read when the set was logged (migration 0016). A trigger fills them from the line the set
    // answers, or total and both sides for a free set. Null only on legacy sets that could not be backfilled: unknown
    loadRule: loadRuleEnum("load_rule"),
    perSide: boolean("per_side"),
    // The id of the program line the set answered, kept with no foreign key so it survives a deleted line or program.
    // `workout_exercise_id` becomes null then, this copy does not. Only the trigger writes it (migration 0016)
    plannedLineId: uuid("planned_line_id"),
    // Integer and not smallint: a long bike ride passes 32767 meters (issue 193)
    reps: integer("reps"),
    // The time taken for a distance. Only a set measured in meters may have it, `reps` then holds the distance
    durationSeconds: integer("duration_seconds"),
    loadKg: kg("load_kg"),
    barId: uuid("bar_id").references(() => bars.id, { onDelete: "set null" }),
    barKg: kg("bar_kg"),
    enteredValue: kg("entered_value"),
    enteredUnit: weightUnitEnum("entered_unit"),
    rpe: numeric("rpe", { precision: 3, scale: 1, mode: "number" }),
    completed: boolean("completed").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    // Two sets of the same exercise in a workout can never share a number
    unique("set_logs_number_unique").on(t.workoutLogId, t.exerciseId, t.setNumber),
    check("set_logs_set_number_positive", sql`${t.setNumber} > 0`),
    // Sanity ceilings for what was done: 200 reps, 24 hours, or 500 km (ADR 0050)
    check("set_logs_reps_range", sql`${t.reps} IS NULL OR ${t.reps} BETWEEN 1 AND (CASE ${t.measure} WHEN 'reps' THEN 200 WHEN 'seconds' THEN 86400 ELSE 500000 END)`),
    check("set_logs_duration", sql`${t.durationSeconds} IS NULL OR (${t.measure} = 'meters' AND ${t.reps} IS NOT NULL AND ${t.durationSeconds} BETWEEN 1 AND 86400)`),
    check("set_logs_load_range", sql`${t.loadKg} IS NULL OR (${t.loadKg} >= 0 AND ${t.loadKg} <= 2000)`),
    check("set_logs_bar_range", sql`${t.barKg} IS NULL OR (${t.barKg} >= 0 AND ${t.barKg} <= 100)`),
    check("set_logs_load_covers_bar", sql`${t.loadKg} IS NULL OR ${t.barKg} IS NULL OR ${t.loadKg} >= ${t.barKg}`),
    check("set_logs_rpe_range", sql`${t.rpe} IS NULL OR (${t.rpe} BETWEEN 1 AND 10)`),
    check("set_logs_entered_positive", sql`${t.enteredValue} IS NULL OR ${t.enteredValue} > 0`),
    // The rule and the side come together, or both are unknown
    check("set_logs_rule_pair", sql`(${t.loadRule} IS NULL) = (${t.perSide} IS NULL)`),
  ],
);

// The prescription of a finished workout, saved when it was finished (migration 0016). It is a copy of what the
// program said that day, kept apart from the performed sets, so editing the program or the 1RM later does not
// change the comparison. There is no owner column, the owner is the one of the log. Only `public.finish_workout`
// writes it: the browser may name the line, never a number, a trigger fills every value from the program.
// `workout_exercise_id` has no foreign key on purpose, the snapshot must survive an edit of the program.
export const workoutLogPrescriptions = pgTable(
  "workout_log_prescriptions",
  {
    workoutLogId: uuid("workout_log_id")
      .notNull()
      .references(() => workoutLogs.id, { onDelete: "cascade" }),
    workoutExerciseId: uuid("workout_exercise_id").notNull(),
    exerciseId: uuid("exercise_id").notNull(),
    // Order of the line inside the session: sections first, then lines
    lineOrder: smallint("line_order").notNull(),
    sets: smallint("sets"),
    repsMin: smallint("reps_min"),
    repsMax: smallint("reps_max"),
    measure: measureEnum("measure").notNull(),
    perSide: boolean("per_side").notNull(),
    loadRule: loadRuleEnum("load_rule").notNull(),
    loadType: loadTypeEnum("load_type").notNull(),
    percent1rm: numeric("percent_1rm", { precision: 5, scale: 2, mode: "number" }),
    fixedKg: kg("fixed_kg"),
    targetRpe: numeric("target_rpe", { precision: 3, scale: 1, mode: "number" }),
    // The 1RM of the day performed_on that a percent load was computed with, and the load in kilograms rounded to plates
    oneRepMaxKg: kg("one_rep_max_kg"),
    prescribedLoadKg: kg("prescribed_load_kg"),
    // Copied from the line with the rest (migration 0029): a free text line, how the amount is read, the equipment and the bar
    prescriptionText: text("prescription_text"),
    unitText: text("unit_text"),
    equipment: text("equipment"),
    barKg: numeric("bar_kg", { precision: 5, scale: 2, mode: "number" }),
    // Copied from the line with the rest (migration 0032, issue 146): the group it was in when the workout was finished
    groupLabel: char("group_label", { length: 1 }),
    groupPosition: smallint("group_position"),
    groupRounds: smallint("group_rounds"),
    groupRestSeconds: smallint("group_rest_seconds"),
    // The rest of the line in seconds, copied from the line by the trigger (migration 0034, issue 182). Null on older copies
    restSeconds: smallint("rest_seconds"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "workout_log_prescriptions_pk", columns: [t.workoutLogId, t.workoutExerciseId] }),
    check("workout_log_prescriptions_order_range", sql`${t.lineOrder} BETWEEN 1 AND 1000`),
    check("workout_log_prescriptions_sets_range", sql`${t.sets} IS NULL OR ${t.sets} BETWEEN 1 AND 100`),
    check("workout_log_prescriptions_reps_range", sql`(${t.repsMin} IS NULL OR ${t.repsMin} BETWEEN 1 AND (CASE ${t.measure} WHEN 'reps' THEN 200 WHEN 'seconds' THEN 28800 ELSE 30000 END)) AND (${t.repsMax} IS NULL OR ${t.repsMax} BETWEEN 1 AND (CASE ${t.measure} WHEN 'reps' THEN 200 WHEN 'seconds' THEN 28800 ELSE 30000 END)) AND (${t.repsMin} IS NULL OR ${t.repsMax} IS NULL OR ${t.repsMin} <= ${t.repsMax})`),
    check("workout_log_prescriptions_percent_range", sql`${t.percent1rm} IS NULL OR (${t.percent1rm} > 0 AND ${t.percent1rm} <= 120)`),
    check("workout_log_prescriptions_fixed_range", sql`${t.fixedKg} IS NULL OR (${t.fixedKg} >= 0 AND ${t.fixedKg} <= 2000)`),
    check("workout_log_prescriptions_rpe_range", sql`${t.targetRpe} IS NULL OR ${t.targetRpe} BETWEEN 1 AND 10`),
    check("workout_log_prescriptions_max_range", sql`${t.oneRepMaxKg} IS NULL OR (${t.oneRepMaxKg} > 0 AND ${t.oneRepMaxKg} <= 2000)`),
    check("workout_log_prescriptions_load_range", sql`${t.prescribedLoadKg} IS NULL OR (${t.prescribedLoadKg} >= 0 AND ${t.prescribedLoadKg} <= 2000)`),
    maxChars("workout_log_prescriptions_prescription_text_len", t.prescriptionText, 120),
    maxChars("workout_log_prescriptions_unit_text_len", t.unitText, 120),
    maxChars("workout_log_prescriptions_equipment_len", t.equipment, 80),
    check("workout_log_prescriptions_bar_kg_range", sql`${t.barKg} IS NULL OR (${t.barKg} > 0 AND ${t.barKg} <= 100)`),
    check("workout_log_prescriptions_group_together", sql`(${t.groupLabel} IS NULL) = (${t.groupPosition} IS NULL) AND (${t.groupLabel} IS NULL) = (${t.groupRounds} IS NULL) AND (${t.groupLabel} IS NOT NULL OR ${t.groupRestSeconds} IS NULL)`),
    check("workout_log_prescriptions_group_label_letter", sql`${t.groupLabel} IS NULL OR ${t.groupLabel} ~ '^[A-Z]$'`),
    check("workout_log_prescriptions_group_position_range", sql`${t.groupPosition} IS NULL OR ${t.groupPosition} BETWEEN 1 AND 10`),
    check("workout_log_prescriptions_group_rounds_range", sql`${t.groupRounds} IS NULL OR ${t.groupRounds} BETWEEN 1 AND 100`),
    check("workout_log_prescriptions_group_rest_range", sql`${t.groupRestSeconds} IS NULL OR ${t.groupRestSeconds} BETWEEN 0 AND 7200`),
    check("workout_log_prescriptions_rest_range", sql`${t.restSeconds} IS NULL OR ${t.restSeconds} BETWEEN 0 AND 7200`),
  ],
);

export const runLogs = pgTable(
  "run_logs",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    workoutId: uuid("workout_id").references(() => workouts.id, { onDelete: "set null" }),
    performedOn: date("performed_on").notNull(),
    distanceKm: numeric("distance_km", { precision: 6, scale: 2, mode: "number" }),
    durationSeconds: integer("duration_seconds"),
    avgHeartRate: smallint("avg_heart_rate"),
    source: dataSourceEnum("source").notNull().default("manual"),
  },
  (t) => [index("run_logs_user_date").on(t.userId, t.performedOn)],
);

export const bodyMetrics = pgTable(
  "body_metrics",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    measuredOn: date("measured_on").notNull(),
    weightKg: kg("weight_kg"),
    bodyFatPercent: numeric("body_fat_percent", { precision: 4, scale: 1, mode: "number" }),
    source: dataSourceEnum("source").notNull().default("manual"),
  },
  (t) => [
    index("body_metrics_user_date").on(t.userId, t.measuredOn),
    // A weight a person could not have, such as a typo or a unit mix up (issue 82). 20 to 500 kg
    check("body_metrics_weight_kg_range", sql`${t.weightKg} IS NULL OR (${t.weightKg} BETWEEN 20 AND 500)`),
  ],
);

// Subjective data the person enters about a day. Not prescribed and not a workout log: sleep, how hard the
// session felt and where it hurts. Owner only, a coach has no scope for it (docs/check-in.md)
export const dailyCheckIns = pgTable(
  "daily_check_ins",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    // The day in the time zone of the person
    checkedOn: date("checked_on").notNull(),
    sleepHours: numeric("sleep_hours", { precision: 3, scale: 1, mode: "number" }),
    sleepQuality: smallint("sleep_quality"),
    sessionEffort: smallint("session_effort"),
    // How the stomach felt that day, 1 to 5, as the person feels it. Nullable, not a nutrition record
    digestiveTolerance: smallint("digestive_tolerance"),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [
    // One row per person per day, a second save of the same day edits it
    unique("daily_check_ins_one_per_day").on(t.userId, t.checkedOn),
    check("daily_check_ins_day_range", sql`${t.checkedOn} >= DATE '2020-01-01'`),
    check("daily_check_ins_sleep_hours_range", sql`${t.sleepHours} IS NULL OR (${t.sleepHours} BETWEEN 0 AND 24)`),
    check("daily_check_ins_sleep_quality_range", sql`${t.sleepQuality} IS NULL OR (${t.sleepQuality} BETWEEN 1 AND 5)`),
    check("daily_check_ins_effort_range", sql`${t.sessionEffort} IS NULL OR (${t.sessionEffort} BETWEEN 1 AND 10)`),
    check("daily_check_ins_digestive_tolerance_range", sql`${t.digestiveTolerance} IS NULL OR (${t.digestiveTolerance} BETWEEN 1 AND 5)`),
    maxChars("daily_check_ins_notes_len", t.notes, 500),
  ],
);

// At most one entry per zone and check-in, so a day holds at most as many as there are zones.
// The owner comes from the check-in, there is no user_id here to forge
export const checkInDiscomforts = pgTable(
  "check_in_discomforts",
  {
    checkInId: uuid("check_in_id")
      .notNull()
      .references(() => dailyCheckIns.id, { onDelete: "cascade" }),
    zone: discomfortZoneEnum("zone").notNull(),
    intensity: smallint("intensity").notNull(),
  },
  (t) => [
    primaryKey({ name: "check_in_discomforts_pk", columns: [t.checkInId, t.zone] }),
    check("check_in_discomforts_intensity_range", sql`${t.intensity} BETWEEN 1 AND 10`),
  ],
);

// ---------- nutrition ----------
// Owner only (ADR 0029 and 0030): no coach scope, no admin policy. Prescribed (targets) and performed (food_logs, water_logs) never share a table

/** The amount as typed by the person, up to three decimals. The canonical value (grams or ml) is stored next to it */
const enteredValue = (name: string) => numeric(name, { precision: 9, scale: 3, mode: "number" });

// Own foods only (source custom), values per 100 g typed by the person and all optional
export const foods = pgTable(
  "foods",
  {
    id: id(),
    source: foodSourceEnum("source").notNull().default("custom"),
    externalId: text("external_id"),
    name: text("name").notNull(),
    brand: text("brand"),
    kcalPer100g: grams("kcal_per_100g"),
    proteinG: grams("protein_g"),
    carbsG: grams("carbs_g"),
    fatG: grams("fat_g"),
    createdBy: uuid("created_by").references(() => profiles.id, { onDelete: "cascade" }),
  },
  (t) => [
    maxChars("foods_external_id_len", t.externalId, 100),
    maxChars("foods_name_len", t.name, 120),
    maxChars("foods_brand_len", t.brand, 120),
    check("foods_custom_only", sql`${t.source} = 'custom' AND ${t.createdBy} IS NOT NULL AND ${t.externalId} IS NULL`),
    check("foods_name_not_blank", sql`char_length(btrim(${t.name})) >= 1`),
    check("foods_kcal_range", sql`${t.kcalPer100g} IS NULL OR (${t.kcalPer100g} >= 0 AND ${t.kcalPer100g} <= 1000)`),
    check("foods_protein_range", sql`${t.proteinG} IS NULL OR (${t.proteinG} >= 0 AND ${t.proteinG} <= 100)`),
    check("foods_carbs_range", sql`${t.carbsG} IS NULL OR (${t.carbsG} >= 0 AND ${t.carbsG} <= 100)`),
    check("foods_fat_range", sql`${t.fatG} IS NULL OR (${t.fatG} >= 0 AND ${t.fatG} <= 100)`),
    // A small tolerance over 100 g for rounding
    check("foods_macro_sum", sql`coalesce(${t.proteinG}, 0) + coalesce(${t.carbsG}, 0) + coalesce(${t.fatG}, 0) <= 105`),
    uniqueIndex("foods_owner_name_unique").on(t.createdBy, sql`lower(${t.name})`),
  ],
);

// A cup of oatmeal is an own portion with its grams, never 240 ml. The owner is the one of the food
export const foodPortions = pgTable(
  "food_portions",
  {
    id: id(),
    foodId: uuid("food_id")
      .notNull()
      .references(() => foods.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    grams: grams("grams").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check("food_portions_label_len", sql`char_length(btrim(${t.label})) BETWEEN 1 AND 60`),
    check("food_portions_grams_range", sql`${t.grams} > 0 AND ${t.grams} <= 5000`),
    index("food_portions_food_id_idx").on(t.foodId),
    uniqueIndex("food_portions_food_label_unique").on(t.foodId, sql`lower(${t.label})`),
  ],
);

// Performed data. A row can be only a name. The values of the food are COPIED here, so editing or deleting the food changes nothing
export const foodLogs = pgTable(
  "food_logs",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    loggedOn: date("logged_on").notNull(),
    meal: mealEnum("meal").notNull(),
    // Text shown, up to 120. Required for new rows by a CHECK that is NOT VALID in the migration (old rows may have no name)
    name: text("name"),
    foodId: uuid("food_id").references(() => foods.id, { onDelete: "set null" }),
    enteredValue: enteredValue("entered_value"),
    enteredUnit: foodEnteredUnitEnum("entered_unit"),
    portionLabel: text("portion_label"),
    // Canonical amount: grams for g, oz and portion, ml for ml, fl_oz and cup_liquid, never both
    grams: grams("grams"),
    ml: grams("ml"),
    kcal: grams("kcal"),
    proteinG: grams("protein_g"),
    carbsG: grams("carbs_g"),
    fatG: grams("fat_g"),
    // A copy of the id of the menu line, no foreign key, like set_logs.planned_line_id
    planItemId: uuid("plan_item_id"),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [
    index("food_logs_user_date").on(t.userId, t.loggedOn),
    check("food_logs_name_required", sql`${t.name} IS NOT NULL`),
    check("food_logs_name_len", sql`${t.name} IS NULL OR char_length(btrim(${t.name})) BETWEEN 1 AND 120`),
    maxChars("food_logs_notes_len", t.notes, 500),
    check("food_logs_portion_label_len", sql`${t.portionLabel} IS NULL OR char_length(btrim(${t.portionLabel})) BETWEEN 1 AND 60`),
    check("food_logs_portion_label_iff_portion", sql`(${t.enteredUnit} IS NOT NULL AND ${t.enteredUnit} = 'portion' AND ${t.portionLabel} IS NOT NULL) OR ((${t.enteredUnit} IS NULL OR ${t.enteredUnit} <> 'portion') AND ${t.portionLabel} IS NULL)`),
    check("food_logs_value_with_unit", sql`(${t.enteredValue} IS NULL) = (${t.enteredUnit} IS NULL)`),
    check("food_logs_entered_value_range", sql`${t.enteredValue} IS NULL OR (${t.enteredValue} > 0 AND ${t.enteredValue} <= 100000)`),
    check("food_logs_grams_range", sql`${t.grams} IS NULL OR (${t.grams} > 0 AND ${t.grams} <= 5000)`),
    check("food_logs_ml_range", sql`${t.ml} IS NULL OR (${t.ml} > 0 AND ${t.ml} <= 5000)`),
    check("food_logs_kcal_range", sql`${t.kcal} IS NULL OR (${t.kcal} >= 0 AND ${t.kcal} <= 8000)`),
    check("food_logs_protein_range", sql`${t.proteinG} IS NULL OR (${t.proteinG} >= 0 AND ${t.proteinG} <= 1000)`),
    check("food_logs_carbs_range", sql`${t.carbsG} IS NULL OR (${t.carbsG} >= 0 AND ${t.carbsG} <= 1000)`),
    check("food_logs_fat_range", sql`${t.fatG} IS NULL OR (${t.fatG} >= 0 AND ${t.fatG} <= 1000)`),
    check("food_logs_one_canonical_amount", sql`${t.grams} IS NULL OR ${t.ml} IS NULL`),
    check(
      "food_logs_amount_matches_unit",
      sql`${t.enteredUnit} IS NULL OR CASE ${t.enteredUnit}
    WHEN 'g' THEN ${t.grams} IS NOT NULL AND ${t.ml} IS NULL AND abs(${t.grams} - ${t.enteredValue}) <= 0.01
    WHEN 'oz' THEN ${t.grams} IS NOT NULL AND ${t.ml} IS NULL AND abs(${t.grams} - ${t.enteredValue} * 28.349523125) <= 0.01
    WHEN 'portion' THEN ${t.grams} IS NOT NULL AND ${t.ml} IS NULL
    WHEN 'ml' THEN ${t.ml} IS NOT NULL AND ${t.grams} IS NULL AND abs(${t.ml} - ${t.enteredValue}) <= 0.01
    WHEN 'fl_oz' THEN ${t.ml} IS NOT NULL AND ${t.grams} IS NULL AND abs(${t.ml} - ${t.enteredValue} * 29.5735295625) <= 0.01
    WHEN 'cup_liquid' THEN ${t.ml} IS NOT NULL AND ${t.grams} IS NULL AND abs(${t.ml} - ${t.enteredValue} * 240) <= 0.01
  END`,
    ),
    // With a food only a mass unit makes sense: the values are per 100 g and there is no density
    check("food_logs_food_needs_mass_unit", sql`${t.foodId} IS NULL OR ${t.enteredUnit} IS NULL OR ${t.enteredUnit} IN ('g', 'oz', 'portion')`),
  ],
);

// Water: one row per addition, so one addition can be removed. The day total is a sum
export const waterLogs = pgTable(
  "water_logs",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    loggedOn: date("logged_on").notNull(),
    enteredValue: enteredValue("entered_value").notNull(),
    enteredUnit: foodEnteredUnitEnum("entered_unit").notNull(),
    ml: grams("ml").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("water_logs_user_date").on(t.userId, t.loggedOn),
    check("water_logs_unit", sql`${t.enteredUnit} IN ('ml', 'fl_oz', 'cup_liquid')`),
    check("water_logs_entered_value_range", sql`${t.enteredValue} > 0 AND ${t.enteredValue} <= 100000`),
    check("water_logs_ml_range", sql`${t.ml} > 0 AND ${t.ml} <= 5000`),
    check(
      "water_logs_amount_matches_unit",
      sql`abs(${t.ml} - ${t.enteredValue} * CASE ${t.enteredUnit} WHEN 'fl_oz' THEN 29.5735295625 WHEN 'cup_liquid' THEN 240 ELSE 1 END) <= 0.01`,
    ),
  ],
);

// Prescribed data. Independent of any menu. The target of a day is found with the rule of ADR 0030: the group with the newest valid_from
// not later than the day, and in it the row of that weekday beats the row with no weekday. A past row is never edited
export const nutritionTargets = pgTable(
  "nutrition_targets",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    validFrom: date("valid_from").notNull(),
    // 1 Monday to 7 Sunday, null for every day
    weekday: smallint("weekday"),
    kcal: grams("kcal"),
    proteinG: grams("protein_g"),
    carbsG: grams("carbs_g"),
    fatG: grams("fat_g"),
    waterMl: grams("water_ml"),
    source: nutritionTargetSourceEnum("source").notNull().default("manual"),
    createdAt: createdAt(),
  },
  (t) => [
    check("nutrition_targets_weekday_range", sql`${t.weekday} IS NULL OR ${t.weekday} BETWEEN 1 AND 7`),
    check("nutrition_targets_one_value", sql`${t.kcal} IS NOT NULL OR ${t.proteinG} IS NOT NULL OR ${t.carbsG} IS NOT NULL OR ${t.fatG} IS NOT NULL OR ${t.waterMl} IS NOT NULL`),
    check("nutrition_targets_kcal_range", sql`${t.kcal} IS NULL OR (${t.kcal} > 0 AND ${t.kcal} <= 10000)`),
    check("nutrition_targets_protein_range", sql`${t.proteinG} IS NULL OR (${t.proteinG} > 0 AND ${t.proteinG} <= 500)`),
    check("nutrition_targets_carbs_range", sql`${t.carbsG} IS NULL OR (${t.carbsG} > 0 AND ${t.carbsG} <= 1500)`),
    check("nutrition_targets_fat_range", sql`${t.fatG} IS NULL OR (${t.fatG} > 0 AND ${t.fatG} <= 500)`),
    check("nutrition_targets_water_range", sql`${t.waterMl} IS NULL OR (${t.waterMl} > 0 AND ${t.waterMl} <= 10000)`),
    // Two partial unique indexes so a NULL weekday does not escape the rule
    uniqueIndex("nutrition_targets_day_unique").on(t.userId, t.validFrom).where(sql`${t.weekday} IS NULL`),
    uniqueIndex("nutrition_targets_weekday_unique").on(t.userId, t.validFrom, t.weekday).where(sql`${t.weekday} IS NOT NULL`),
  ],
);

// Owner only and NOT in profiles: a coach with an accepted link reads the profile row, and even the fact that nutrition is on is sensitive.
// No row means nutrition off and calories, macros and water hidden (the app fails closed)
export const nutritionPreferences = pgTable("nutrition_preferences", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => profiles.id, { onDelete: "cascade" }),
  nutritionEnabled: boolean("nutrition_enabled").notNull().default(false),
  hideCalories: boolean("hide_calories").notNull().default(false),
  hideMacros: boolean("hide_macros").notNull().default(false),
  // Migration 0042. Hides the water everywhere. Visible by default, and a read that fails hides it (the app fails closed)
  hideWater: boolean("hide_water").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Prescribed menu (migration 0039, ADR 0030). Owner only like the rest of nutrition. No column is shared with food_logs: copying a line to the log
// is a user action that inserts a food_logs row with plan_item_id. One active plan per person, like programs (ADR 0015)
export const mealPlans = pgTable(
  "meal_plans",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    notes: text("notes"),
    startsOn: date("starts_on"),
    endsOn: date("ends_on"),
    source: mealPlanSourceEnum("source").notNull().default("manual"),
    status: programStatusEnum("status").notNull().default("draft"),
    createdAt: createdAt(),
  },
  (t) => [
    check("meal_plans_name_len", sql`char_length(btrim(${t.name})) BETWEEN 1 AND 120`),
    maxChars("meal_plans_notes_len", t.notes, 500),
    check("meal_plans_dates_order", sql`${t.startsOn} IS NULL OR ${t.endsOn} IS NULL OR ${t.endsOn} >= ${t.startsOn}`),
    index("meal_plans_user").on(t.userId),
    uniqueIndex("meal_plans_one_active_per_user").on(t.userId).where(sql`${t.status} = 'active'`),
  ],
);

// The owner is the one of the plan. Amounts follow the same unit rules as food_logs
export const mealPlanItems = pgTable(
  "meal_plan_items",
  {
    id: id(),
    mealPlanId: uuid("meal_plan_id")
      .notNull()
      .references(() => mealPlans.id, { onDelete: "cascade" }),
    // 1 Monday to 7 Sunday, null for every day. A weekday replaces the every-day items of the same meal only
    weekday: smallint("weekday"),
    meal: mealEnum("meal").notNull(),
    position: smallint("position").notNull().default(0),
    foodId: uuid("food_id").references(() => foods.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    enteredValue: enteredValue("entered_value"),
    enteredUnit: foodEnteredUnitEnum("entered_unit"),
    portionLabel: text("portion_label"),
    grams: grams("grams"),
    ml: grams("ml"),
    // As written in the plan, all optional
    kcal: grams("kcal"),
    proteinG: grams("protein_g"),
    carbsG: grams("carbs_g"),
    fatG: grams("fat_g"),
    notes: text("notes"),
  },
  (t) => [
    index("meal_plan_items_plan").on(t.mealPlanId),
    index("meal_plan_items_food_id_idx").on(t.foodId),
    check("meal_plan_items_weekday_range", sql`${t.weekday} IS NULL OR ${t.weekday} BETWEEN 1 AND 7`),
    check("meal_plan_items_position_range", sql`${t.position} BETWEEN 0 AND 9999`),
    check("meal_plan_items_name_len", sql`char_length(btrim(${t.name})) BETWEEN 1 AND 120`),
    maxChars("meal_plan_items_notes_len", t.notes, 200),
    check("meal_plan_items_portion_label_len", sql`${t.portionLabel} IS NULL OR char_length(btrim(${t.portionLabel})) BETWEEN 1 AND 60`),
    check("meal_plan_items_portion_label_iff_portion", sql`(${t.enteredUnit} IS NOT NULL AND ${t.enteredUnit} = 'portion' AND ${t.portionLabel} IS NOT NULL) OR ((${t.enteredUnit} IS NULL OR ${t.enteredUnit} <> 'portion') AND ${t.portionLabel} IS NULL)`),
    check("meal_plan_items_value_with_unit", sql`(${t.enteredValue} IS NULL) = (${t.enteredUnit} IS NULL)`),
    check("meal_plan_items_entered_value_range", sql`${t.enteredValue} IS NULL OR (${t.enteredValue} > 0 AND ${t.enteredValue} <= 100000)`),
    check("meal_plan_items_grams_range", sql`${t.grams} IS NULL OR (${t.grams} > 0 AND ${t.grams} <= 5000)`),
    check("meal_plan_items_ml_range", sql`${t.ml} IS NULL OR (${t.ml} > 0 AND ${t.ml} <= 5000)`),
    check("meal_plan_items_kcal_range", sql`${t.kcal} IS NULL OR (${t.kcal} >= 0 AND ${t.kcal} <= 8000)`),
    check("meal_plan_items_protein_range", sql`${t.proteinG} IS NULL OR (${t.proteinG} >= 0 AND ${t.proteinG} <= 1000)`),
    check("meal_plan_items_carbs_range", sql`${t.carbsG} IS NULL OR (${t.carbsG} >= 0 AND ${t.carbsG} <= 1000)`),
    check("meal_plan_items_fat_range", sql`${t.fatG} IS NULL OR (${t.fatG} >= 0 AND ${t.fatG} <= 1000)`),
    check("meal_plan_items_one_canonical_amount", sql`${t.grams} IS NULL OR ${t.ml} IS NULL`),
    check(
      "meal_plan_items_amount_matches_unit",
      sql`${t.enteredUnit} IS NULL OR CASE ${t.enteredUnit}
    WHEN 'g' THEN ${t.grams} IS NOT NULL AND ${t.ml} IS NULL AND abs(${t.grams} - ${t.enteredValue}) <= 0.01
    WHEN 'oz' THEN ${t.grams} IS NOT NULL AND ${t.ml} IS NULL AND abs(${t.grams} - ${t.enteredValue} * 28.349523125) <= 0.01
    WHEN 'portion' THEN ${t.grams} IS NOT NULL AND ${t.ml} IS NULL
    WHEN 'ml' THEN ${t.ml} IS NOT NULL AND ${t.grams} IS NULL AND abs(${t.ml} - ${t.enteredValue}) <= 0.01
    WHEN 'fl_oz' THEN ${t.ml} IS NOT NULL AND ${t.grams} IS NULL AND abs(${t.ml} - ${t.enteredValue} * 29.5735295625) <= 0.01
    WHEN 'cup_liquid' THEN ${t.ml} IS NOT NULL AND ${t.grams} IS NULL AND abs(${t.ml} - ${t.enteredValue} * 240) <= 0.01
  END`,
    ),
    check("meal_plan_items_food_needs_mass_unit", sql`${t.foodId} IS NULL OR ${t.enteredUnit} IS NULL OR ${t.enteredUnit} IN ('g', 'oz', 'portion')`),
  ],
);

// ---------- adaptation and health integration ----------

export const planRevisions = pgTable("plan_revisions", {
  id: id(),
  programId: uuid("program_id")
    .notNull()
    .references(() => programs.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
  inputSummary: jsonb("input_summary"),
  proposal: jsonb("proposal"),
  model: text("model"),
  status: planRevisionStatusEnum("status").notNull().default("proposed"),
}, (t) => [
    maxChars("plan_revisions_model_len", t.model, 80),
    maxBytes("plan_revisions_input_size", t.inputSummary, 65536),
    maxBytes("plan_revisions_proposal_size", t.proposal, 262144),
  ]);

export const healthSamples = pgTable(
  "health_samples",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    value: numeric("value", { mode: "number" }).notNull(),
    unit: text("unit").notNull(),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }),
    source: healthSourceEnum("source").notNull(),
    externalId: text("external_id").notNull(),
  },
  (t) => [
    maxChars("health_samples_type_len", t.type, 60),
    maxChars("health_samples_unit_len", t.unit, 20),
    maxChars("health_samples_external_id_len", t.externalId, 100),
    unique("health_samples_external").on(t.userId, t.source, t.externalId)],
);

// ---------- authentication guard ----------

// How many times the current password was checked (right or wrong) in the current window, per person and per action. No grants and no
// policies: nobody reads or writes it directly, only the function of migration 0019 does, always for auth.uid().
// The limits (5 tries per 30 minutes) live in those functions, see docs/auth.md
export const authAttempts = pgTable(
  "auth_attempts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    failures: smallint("failures").notNull().default(0),
    windowStartedAt: timestamp("window_started_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // One row per person and action, so the table can never grow past the number of known actions
    primaryKey({ name: "auth_attempts_pk", columns: [t.userId, t.action] }),
    // 'current_password' is the check of the current password (0019), 'export_data' counts the exports of the account (0022)
    check("auth_attempts_action_known", sql`${t.action} IN ('current_password', 'export_data')`),
    check("auth_attempts_failures_range", sql`${t.failures} BETWEEN 0 AND 100`),
  ],
);

// Counter of failed sign ins and of recovery requests BEFORE a person is signed in (migration 0049, issue 49). The key is a
// keyed hash (HMAC) made by the server of the app, never an email and never an address, so the table holds no personal data
// and a caller of the API who does not know the server secret cannot lock another person out. Like auth_attempts it has
// row level security and no policy and no grant: only the functions of the migration touch it. Rows are bounded by a
// fixed list of scopes and actions, a key of 64 hex characters and a cap on the number of rows, see docs/bots-abuse.md
export const authThrottle = pgTable(
  "auth_throttle",
  {
    scope: text("scope").notNull(),
    action: text("action").notNull(),
    keyHash: text("key_hash").notNull(),
    failures: smallint("failures").notNull().default(0),
    windowStartedAt: timestamp("window_started_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "auth_throttle_pk", columns: [t.scope, t.action, t.keyHash] }),
    check("auth_throttle_scope_known", sql`${t.scope} IN ('account', 'client')`),
    check("auth_throttle_action_known", sql`${t.action} IN ('sign_in', 'recovery')`),
    check("auth_throttle_key_shape", sql`${t.keyHash} ~ '^[0-9a-f]{64}$'`),
    check("auth_throttle_failures_range", sql`${t.failures} BETWEEN 0 AND 1000`),
    index("auth_throttle_window_idx").on(t.windowStartedAt),
  ],
);

// Counter of the writes of a signed in person, per bucket (migration 0050, issue 100, ADR 0046). A trigger on each table that a person
// writes counts one write per transaction and refuses the write over the limit, so the limit holds for any caller of the API, not
// only for our app. Like auth_attempts it has row level security, no policy and no grant: only the trigger function touches it. The
// only personal data is the user id, with cascade, so an account erasure removes the rows. Rows are bounded: one per person and bucket.
export const writeThrottle = pgTable(
  "write_throttle",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    bucket: text("bucket").notNull(),
    writes: integer("writes").notNull().default(0),
    windowStartedAt: timestamp("window_started_at", { withTimezone: true }).notNull().defaultNow(),
    // The id of the last transaction that counted, so many statements of one action (a program import) count once
    lastXid: bigint("last_xid", { mode: "number" }).notNull().default(0),
  },
  (t) => [
    primaryKey({ name: "write_throttle_pk", columns: [t.userId, t.bucket] }),
    check(
      "write_throttle_bucket_known",
      sql`${t.bucket} IN ('workout_sets', 'workout_logs', 'check_ins', 'maxes', 'food_log', 'water', 'nutrition_setup', 'profile', 'library', 'health_samples', 'coach_links')`,
    ),
    check("write_throttle_writes_range", sql`${t.writes} BETWEEN 0 AND 100000`),
  ],
);

// Append only record of every role change (migration 0022). Admin read only: no policy and no grant for writes, the
// trigger of profiles fills it. The ids have NO foreign key on purpose: the row survives the erasure of an account,
// where erase_my_account sets the id of that person to NULL (anonymised, never deleted). The trigger of the table
// refuses any other update and every delete
export const roleAudit = pgTable(
  "role_audit",
  {
    id: id(),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
    targetUserId: uuid("target_user_id"),
    actorUserId: uuid("actor_user_id"),
    oldRole: roleEnum("old_role").notNull(),
    newRole: roleEnum("new_role").notNull(),
    reason: text("reason"),
  },
  (t) => [
    maxChars("role_audit_reason_len", t.reason, 200),
    check("role_audit_role_changed", sql`${t.oldRole} <> ${t.newRole}`),
    index("role_audit_changed_at").on(t.changedAt),
    index("role_audit_target").on(t.targetUserId),
    index("role_audit_actor").on(t.actorUserId),
  ],
);

// Erasure log for restores (migration 0048, ADR 0042). One row per erased account: the opaque id and the date, nothing
// else. NO foreign key on purpose: the account is gone when the row is written. Written only by erase_my_account(),
// read by admins only, purged by purge_erasure_tombstones(). Its only purpose is to erase the account again after a
// restore of an older backup, see docs/backups.md
export const erasureTombstones = pgTable("erasure_tombstones", {
  userId: uuid("user_id").primaryKey(),
  erasedAt: timestamp("erased_at", { withTimezone: true }).notNull().defaultNow(),
});

// Browser families a person has signed in from, for the new device notice (issue 123, ADR 0040, option B). The value is a salted hash of the
// browser and system family, never the user agent, the IP or a place. Row level security on, no policy and no grant for the API roles: only
// the function public.register_device touches it, so the table cannot be read as a device list. Deleted with the profile (cascade).
export const knownDevices = pgTable(
  "known_devices",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    deviceHash: text("device_hash").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "known_devices_pk", columns: [t.userId, t.deviceHash] }),
    check("known_devices_hash_shape", sql`${t.deviceHash} ~ '^[0-9a-f]{64}$'`),
  ],
);

// The random salt of each person and the time of the last notice, in a table of its own so the salt never sits beside the hashes. Same
// protection as known_devices: no policy, no grant, cascade with the profile. One row per person.
export const deviceSecrets = pgTable(
  "device_secrets",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => profiles.id, { onDelete: "cascade" }),
    salt: text("salt").notNull(),
    lastNoticeAt: timestamp("last_notice_at", { withTimezone: true }),
  },
  (t) => [check("device_secrets_salt_length", sql`length(${t.salt}) BETWEEN 32 AND 128`)],
);
