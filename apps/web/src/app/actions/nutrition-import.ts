"use server";

import {
  buildImportedTargetRows,
  buildNutritionImportPreview,
  dayInTimeZone,
  isCalendarDay,
  isValidTimeZone,
  NUTRITION_IMPORT_LIMITS,
  nutritionImportFailure,
  parseFoodDecisions,
  parseNutritionText,
  resolveMealPlan,
  targetRowsHidden,
  targetDateProblem,
  type NutritionImport,
  type NutritionImportCode,
  type NutritionImportPreview,
  type OwnFood,
} from "@gym/shared";
import { z } from "zod";
import { assertConsent } from "@/lib/consent-gate";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { writeGate } from "@/lib/nutrition-write";
import { signedInUserId } from "@/lib/signed-in-user";
import { createClient } from "@/lib/supabase/server";

// Import of targets and a menu from a file (issue 211, ADR 0029 and 0030). The file is read in the browser as text and sent here, parsed again in memory,
// and NEVER stored, logged or echoed: an error is a code and a line, and a failure of the database is one of four fixed codes (the message, detail and where
// of the driver are never returned, a cast of bad JSON can carry a piece of the payload in them). Three actions:
//   * preview: reads, writes nothing. The numbers the person hides are left out of the answer on the server
//   * save the menu: ONE call to public.create_meal_plan, always a draft
//   * use the targets: a SEPARATE explicit step, one atomic insert of a group, never in the same step as the menu
// Each one asks for the consent first, then the release switch (off means a fixed error before the database is touched), then the preferences.

export type ImportIssueView = { line: number | null; code: NutritionImportCode };

export type ImportError =
  | "consent_required" | "unavailable" | "feature_off" | "nutrition_off" | "invalid_input" | "invalid_file" | "unresolved" | "duplicate_draft"
  | "limit_menus" | "limit_foods" | "limit_targets" | "limit_reached" | "rejected" | "save_failed" | "session_expired";

export type ImportPreviewState = {
  error?: ImportError;
  /** The problems of the file, up to 30, each a line and a code. Never text of the file */
  issues?: ImportIssueView[];
  truncated?: number;
  preview?: NutritionImportPreview;
};

export type ImportMenuState = { error?: ImportError; issues?: ImportIssueView[]; saved?: boolean };

export type ImportTargetsState = {
  error?: ImportError | "not_confirmed" | "no_targets" | "targets_hidden" | "date" | "date_past" | "date_far" | "duplicate_group";
  fieldErrors?: { validFrom?: "date" | "date_past" | "date_far" | "duplicate_group" };
  saved?: boolean;
};

// A character is at least one byte, so a text above this is above the limit of the format for sure: it is refused before it is parsed
const MAX_TEXT = NUTRITION_IMPORT_LIMITS.maxBytes + 1000;
const fileSchema = z.string().min(1).max(MAX_TEXT);
const idSchema = z.uuid();
const portionRowSchema = z.object({ label: z.string(), grams: z.union([z.number(), z.string().regex(/^\d+(\.\d+)?$/).transform(Number)]) });
const ownFoodSchema = z.object({ id: idSchema, name: z.string(), food_portions: z.array(portionRowSchema) });
/** A person keeps at most 500 own foods (ADR 0030), so one read holds them all. A read that fills the page is refused rather than guessed */
const OWN_FOODS_READ = 501;

/**
 * The own foods of the person with their portions, for matching by name. Only the id, the name and the portions are selected: no kcal and no macro of a
 * food is read, so a hidden number cannot come from here (ADR 0029). The table is creator only under row level security.
 */
async function readOwnFoods(supabase: Awaited<ReturnType<typeof createClient>>, userId: string): Promise<OwnFood[] | null> {
  const result = await supabase.from("foods").select("id, name, food_portions(label, grams)").eq("created_by", userId).order("name").limit(OWN_FOODS_READ);
  if (result.error) return null;
  const rows = z.array(ownFoodSchema).safeParse(result.data);
  if (!rows.success || rows.data.length >= OWN_FOODS_READ) return null;
  return rows.data.map((row) => ({ id: row.id, name: row.name, portions: row.food_portions.map((portion) => ({ label: portion.label, grams: portion.grams })) }));
}

type Opened = { ok: true; doc: NutritionImport; lineOf: (path: readonly (string | number)[]) => number | null; text: string } | { ok: false; state: ImportPreviewState };

function openFile(formData: FormData): Opened {
  const file = fileSchema.safeParse(formData.get("file"));
  if (!file.success) return { ok: false, state: { error: "invalid_input" } };
  const parsed = parseNutritionText(file.data);
  if (!parsed.ok) return { ok: false, state: { error: "invalid_file", issues: parsed.errors.map((error) => ({ line: error.line, code: error.code })), truncated: parsed.truncated } };
  return { ok: true, doc: parsed.doc, lineOf: parsed.lineOf, text: file.data };
}

/**
 * Reads the file and answers with the preview. It writes nothing. The numbers the person hides (calories, macros) are left out of the answer here, on
 * the server, so they never travel to the screen: the preview says in words that the file has numbers that are not shown
 */
export async function previewNutritionImportAction(_previous: ImportPreviewState, formData: FormData): Promise<ImportPreviewState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  if (!nutritionFeatureEnabled()) return { error: "feature_off" };
  const userId = await signedInUserId();
  if (userId === null) return {};
  const gate = await writeGate();
  if ("error" in gate) return { error: gate.error };

  const opened = openFile(formData);
  if (!opened.ok) return opened.state;

  const supabase = await createClient();
  const own = await readOwnFoods(supabase, userId);
  if (own === null) return { error: "unavailable" };
  return { preview: buildNutritionImportPreview(opened.doc, own, { kcal: gate.visible.kcal, macros: gate.visible.macros, water: gate.visible.water }) };
}

/**
 * Saves the menu of the file as a DRAFT through public.create_meal_plan, in one call (all or nothing, the foods the person chose to create included).
 * The file is read again here and the decisions of the person are applied again: nothing the screen computed is trusted. It never writes targets.
 */
export async function saveImportedMenuAction(_previous: ImportMenuState, formData: FormData): Promise<ImportMenuState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  if (!nutritionFeatureEnabled()) return { error: "feature_off" };
  const userId = await signedInUserId();
  if (userId === null) return {};
  const gate = await writeGate();
  if ("error" in gate) return { error: gate.error };

  const opened = openFile(formData);
  if (!opened.ok) return { error: opened.state.error ?? "invalid_input", ...(opened.state.issues ? { issues: opened.state.issues } : {}) };
  const decisions = parseFoodDecisions(formData.get("decisions") ?? "{}");
  if (decisions === null) return { error: "invalid_input" };

  const supabase = await createClient();
  const own = await readOwnFoods(supabase, userId);
  if (own === null) return { error: "unavailable" };

  const plan = resolveMealPlan(opened.doc, own, decisions);
  if (!plan.ok) {
    if (plan.reason === "unresolved") return { error: "unresolved" };
    return { error: "invalid_file", issues: plan.problems.map((problem) => ({ line: opened.lineOf(problem.path), code: problem.code })) };
  }
  // A file with no line has nothing to save as a menu: the screen does not offer it, and a hand made request is refused here
  if (plan.payload.items.length === 0) return { error: "invalid_input" };

  // A second save of the same file would make a second draft (there is no list of menus yet). Ids only are read: a draft of the import with this name made in the last 10 minutes
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const recent = await supabase.from("meal_plans").select("id").eq("user_id", userId).eq("source", "import").eq("name", plan.payload.name).gte("created_at", since).limit(1);
  if (recent.error) return { error: nutritionImportFailure(recent.error) };
  if (recent.data && recent.data.length > 0) return { error: "duplicate_draft" };

  let planId: unknown;
  try {
    const { data, error } = await supabase.rpc("create_meal_plan", { p_plan: plan.payload });
    // Only the code of the failure is looked at. Never the message, the detail or the where, and nothing is logged
    if (error) return { error: nutritionImportFailure(error) };
    planId = data;
  } catch {
    // The request never got an answer, so the database may or may not have the menu
    return { error: "unavailable" };
  }
  if (!idSchema.safeParse(planId).success) return { error: "save_failed" };
  return { saved: true };
}

/**
 * The SEPARATE step that makes the targets of the file the targets of the person from a day: the checkbox has to be on (a hand made request without it
 * writes nothing), the day is today up to today plus 366 days in the time zone of the profile, a group that already starts that day is refused, and the rows
 * go in as one insert with `source = 'import'`. The values are the ones of the file, hidden ones included when the row also has a visible number: hiding is a
 * display preference and storage works as before (ADR 0029). A file with a row whose numbers are all hidden is refused (`targets_hidden`). It is not part of saving the menu, and saving the menu never calls it.
 */
export async function saveImportedTargetsAction(_previous: ImportTargetsState, formData: FormData): Promise<ImportTargetsState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  if (!nutritionFeatureEnabled()) return { error: "feature_off" };
  // The box is off by default and has to be on: anything but the exact value a checkbox posts is "no"
  if (formData.get("useTargets") !== "on") return { error: "not_confirmed" };
  const userId = await signedInUserId();
  if (userId === null) return {};
  const gate = await writeGate();
  if ("error" in gate) return { error: gate.error };

  const opened = openFile(formData);
  if (!opened.ok) return { error: opened.state.error ?? "invalid_input" };
  const targets = opened.doc.targets ?? [];
  if (targets.length === 0) return { error: "no_targets" };
  // A row whose numbers are ALL hidden cannot be used: the person would turn on targets they cannot see (health reviewer decision 4). The screen disables the box,
  // and this check is the one that counts. The row is shown again by turning off the matching hide flags in My account
  if (targetRowsHidden(targets, gate.visible)) return { error: "targets_hidden" };

  const supabase = await createClient();
  const profile = await supabase.from("profiles").select("timezone").eq("id", userId).maybeSingle();
  if (profile.error) return { error: nutritionImportFailure(profile.error) };
  const zone = typeof profile.data?.timezone === "string" && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC";
  const today = dayInTimeZone(zone);

  const validFrom = formData.get("validFrom");
  if (typeof validFrom !== "string" || !isCalendarDay(validFrom)) return { error: "invalid_input", fieldErrors: { validFrom: "date" } };
  const problem = targetDateProblem(validFrom, today);
  if (problem) return { error: "invalid_input", fieldErrors: { validFrom: problem === "past" ? "date_past" : "date_far" } };

  const rows = buildImportedTargetRows(userId, validFrom, targets);
  if (rows === null) return { error: "invalid_input" };

  // A new group never joins an existing one (ADR 0030): the unique indexes only collide on the SAME weekday, so a group of other weekdays would sit
  // beside the rows of the group of that day and silently change it. Ids only, no value is read
  const existing = await supabase.from("nutrition_targets").select("id").eq("user_id", userId).eq("valid_from", validFrom).limit(1);
  if (existing.error) return { error: nutritionImportFailure(existing.error) };
  if (existing.data && existing.data.length > 0) return { error: "invalid_input", fieldErrors: { validFrom: "duplicate_group" } };

  try {
    const inserted = await supabase.from("nutrition_targets").insert(rows);
    if (inserted.error) {
      // 23505: a group of that day was saved at the same moment. 42501: the policy refused the day (a clock or a time zone that moved)
      if (inserted.error.code === "23505") return { error: "invalid_input", fieldErrors: { validFrom: "duplicate_group" } };
      if (inserted.error.code === "42501") return { error: "invalid_input", fieldErrors: { validFrom: "date_past" } };
      return { error: nutritionImportFailure(inserted.error) };
    }
  } catch {
    return { error: "unavailable" };
  }
  return { saved: true };
}

