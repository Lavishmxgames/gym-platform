import {
  menuCoversDay,
  menuItemReadSchema,
  menuLinesForDay,
  menuReadSchema,
  type MenuItemRead,
  type MenuRead,
  type Meal,
} from "@gym/shared";
import { z } from "zod";
import type { createClient } from "@/lib/supabase/server";

// The menus of nutrition (issue 212): the codes of the actions, how a failure of the database becomes one of them, and the one read that the log page
// and the Today block share. Nothing here returns text of the database: every failure is a fixed code that the screen turns into a translated sentence.

/** What the three actions of the menus answer with when something is wrong. Each one has a sentence in `Nutrition.errors` */
export type MenuError =
  | "consent_required" | "unavailable" | "feature_off" | "nutrition_off" | "invalid_input"
  | "out_of_window" | "not_found" | "plan_finished" | "plan_empty" | "plan_not_active" | "conflict" | "session" | "save_failed";

/**
 * Maps a failure of activate_meal_plan, finish_meal_plan or remove_meal_plan (0040) to a fixed code. Only the CODE and the fixed PREFIX of the message are
 * looked at, the message itself is never returned, logged or stored. No code, or a 5xx, is an outage
 */
export function menuFailure(error: { code?: string | undefined; message?: string | undefined }): MenuError {
  if (!error.code || error.code.startsWith("5")) return "unavailable";
  const message = typeof error.message === "string" ? error.message : "";
  if (error.code === "42501" && message.startsWith("not signed in")) return "session";
  if (error.code === "P0002") return "not_found";
  if (error.code === "23505") return "conflict";
  if (error.code === "23514") {
    if (message.startsWith("start_out_of_window")) return "out_of_window";
    if (message.startsWith("plan_finished")) return "plan_finished";
    if (message.startsWith("plan_empty")) return "plan_empty";
    if (message.startsWith("plan_not_active")) return "plan_not_active";
    if (message.startsWith("invalid_plan")) return "invalid_input";
  }
  return "save_failed";
}

type Client = Awaited<ReturnType<typeof createClient>>;

/** A 600 line menu is the cap of the database (ADR 0030), so one read holds a whole menu */
const MAX_LINES = 600;

export type MenuOfTheDay =
  | { state: "none" }
  | { state: "error" }
  | { state: "later"; name: string; startsOn: string }
  | { state: "ready"; planId: string; name: string; groups: { meal: Meal; lines: MenuItemRead[] }[] };

/** The lines are read with these columns only. The log page passes the visible ones, the Today block passes none of the values */
const planSchema = menuReadSchema.pick({ id: true, name: true, status: true, starts_on: true, ends_on: true });

/**
 * What the ACTIVE menu prescribes for a day. Prescribed data only: it reads meal_plans and meal_plan_items and never food_logs. `columns` is the select
 * of the lines, built from the preferences by the caller, so a hidden calorie or macro is never selected. The weekday rule (ADR 0030) is applied here
 * by one function of packages/shared. A failed read is `error`, never an empty menu, so an outage is not passed for "nothing to eat today"
 */
export async function loadMenuOfTheDay(supabase: Client, userId: string, day: string, columns: string): Promise<MenuOfTheDay> {
  const planResult = await supabase.from("meal_plans").select("id, name, status, starts_on, ends_on").eq("user_id", userId).eq("status", "active").limit(1);
  if (planResult.error) return { state: "error" };
  const plans = z.array(planSchema).safeParse(planResult.data ?? []);
  if (!plans.success) return { state: "error" };
  const plan = plans.data[0];
  if (!plan) return { state: "none" };
  if (plan.starts_on !== null && plan.starts_on > day) return { state: "later", name: plan.name, startsOn: plan.starts_on };
  if (!menuCoversDay(plan, day)) return { state: "none" };

  const itemsResult = await supabase.from("meal_plan_items").select(columns).eq("meal_plan_id", plan.id).order("position", { ascending: true }).limit(MAX_LINES);
  if (itemsResult.error) return { state: "error" };
  const items = z.array(menuItemReadSchema).safeParse(itemsResult.data ?? []);
  if (!items.success) return { state: "error" };
  return { state: "ready", planId: plan.id, name: plan.name, groups: menuLinesForDay(items.data, day) };
}

/** The fields of a menu that the list and the detail draw */
export type MenuSummary = Pick<MenuRead, "id" | "name" | "notes" | "status" | "starts_on" | "ends_on" | "source">;
