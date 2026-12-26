"use server";

import {
  activateMenuInputSchema,
  buildPlanLogInsert,
  dayInLogWindow,
  dayInTimeZone,
  isCalendarDay,
  isValidTimeZone,
  menuCoversDay,
  menuItemReadSchema,
  menuStartProblem,
  menuOfTheDayVisible,
  visibleMenuItemColumns,
} from "@gym/shared";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { assertConsent, requireConsentForAction } from "@/lib/consent-gate";
import { menuFailure, type MenuError } from "@/lib/nutrition-menus";
import { removalMode, SAVED_DATA_HREF } from "@/lib/nutrition-removal";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { failure, todayOf, writeGate } from "@/lib/nutrition-write";
import { signedInUserId } from "@/lib/signed-in-user";
import { createClient } from "@/lib/supabase/server";

// The actions of the menus (issue 212, ADR 0015, ADR 0029 and 0030): activate, finish and remove a menu, and copy one line of the menu of the day to the
// log. Every one of them goes in the same order: the consent check FIRST (nothing is read before it), then the release switch (off is a fixed error
// before the database is touched), then the person from the session, then nutrition ON for that person. The menu is never written by the page: the
// status changes only through the functions of migration 0040 (the person has no UPDATE right on it), and the owner is always the session.

export type MenuState = { error?: MenuError; saved?: boolean; finishedPrevious?: boolean };

export type CopyState = { error?: MenuError | "day_window" | "invalid_line" | "limit_reached" | "rate_limited"; saved?: boolean };

const idSchema = z.uuid();

/** The gate shared by the actions of this file, AFTER the consent check that each action starts with (the scan test enforces it) */
async function enter() {
  if (!nutritionFeatureEnabled()) return { error: "feature_off" } as const;
  const userId = await signedInUserId();
  if (userId === null) return { done: true } as const;
  const gate = await writeGate();
  if ("error" in gate) return { error: gate.error } as const;
  return { userId, visible: gate.visible } as const;
}

/**
 * The gate of the REMOVAL of a menu (issue 226): the same order (the consent check came first, then the release switch, then the session), but nutrition
 * may be ON or OFF. A person who turned it off must still be able to delete what they saved. Only an unreadable preference refuses (fail closed)
 */
async function enterToRemove() {
  if (!nutritionFeatureEnabled()) return { error: "feature_off" } as const;
  const userId = await signedInUserId();
  if (userId === null) return { done: true } as const;
  const mode = await removalMode();
  if (mode === "unavailable") return { error: "unavailable" } as const;
  return { userId, mode } as const;
}

function refresh(locale: string, planId?: string) {
  revalidatePath(`/${locale}/app/nutrition/menus`);
  if (planId) revalidatePath(`/${locale}/app/nutrition/menus/${planId}`);
  revalidatePath(`/${locale}/app/nutrition/log`);
  revalidatePath(`/${locale}/app`);
}

/**
 * Makes a menu the active one with a start date. The database function `activate_meal_plan` does it in one transaction: it finishes the menu that was
 * active (so switching never fails), refuses a finished menu and an empty draft, and checks the owner and the window of the start date again. The check
 * here only gives a clear answer without a round trip. Nothing about the menu travels in an address, the form is sent by POST.
 */
export async function activateMenuAction(_previous: MenuState, formData: FormData): Promise<MenuState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const entered = await enter();
  if ("done" in entered) return { error: "unavailable" };
  if ("error" in entered) return { error: entered.error };

  const parsed = activateMenuInputSchema.safeParse({ planId: formData.get("planId"), startsOn: formData.get("startsOn") });
  if (!parsed.success) return { error: "invalid_input" };
  const input = parsed.data;
  const locale = await getLocale();

  const supabase = await createClient();
  // Today in the time zone of the person, UTC when the profile has none that works, the same rule as the database (app.profile_today)
  const profile = await supabase.from("profiles").select("timezone").eq("id", entered.userId).maybeSingle();
  if (profile.error) return { error: "unavailable" };
  if (menuStartProblem(input.startsOn, todayOf(profile.data)) !== null) return { error: "out_of_window" };

  try {
    const { data, error } = await supabase.rpc("activate_meal_plan", { p_plan: input.planId, p_starts_on: input.startsOn });
    if (error) return { error: menuFailure(error) };
    refresh(locale, input.planId);
    return { saved: true, finishedPrevious: typeof data === "string" };
  } catch {
    // The request never got an answer: the page shows the truth after a refresh
    return { error: "unavailable" };
  }
}

/** Finishes the active menu of the person. Finishing a finished menu changes nothing, so a second click is harmless */
export async function finishMenuAction(_previous: MenuState, formData: FormData): Promise<MenuState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const entered = await enter();
  if ("done" in entered) return { error: "unavailable" };
  if ("error" in entered) return { error: entered.error };

  const planId = idSchema.safeParse(formData.get("planId"));
  if (!planId.success) return { error: "invalid_input" };
  const locale = await getLocale();

  const supabase = await createClient();
  try {
    const { error } = await supabase.rpc("finish_meal_plan", { p_plan: planId.data });
    if (error) return { error: menuFailure(error) };
  } catch {
    return { error: "unavailable" };
  }
  refresh(locale, planId.data);
  return { saved: true };
}

/**
 * Removes a menu, in any status, with its lines (they go by cascade in the database). What was logged stays: a log row only keeps the id of the line it
 * came from. Allowed outside any window (the data is the person's) and with nutrition ON or OFF (issue 226). On success it goes back to the list, or to the
 * neutral page of saved data when nutrition is off
 */
export async function removeMenuAction(_previous: MenuState, formData: FormData): Promise<MenuState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const entered = await enterToRemove();
  if ("done" in entered) return { error: "unavailable" };
  if ("error" in entered) return { error: entered.error };

  const planId = idSchema.safeParse(formData.get("planId"));
  if (!planId.success) return { error: "invalid_input" };
  const locale = await getLocale();

  const supabase = await createClient();
  try {
    const { error } = await supabase.rpc("remove_meal_plan", { p_plan: planId.data });
    if (error) return { error: menuFailure(error) };
  } catch {
    return { error: "unavailable" };
  }
  refresh(locale);
  redirect({ href: entered.mode === "off" ? `${SAVED_DATA_HREF}?removed=1` : "/app/nutrition/menus?removed=1", locale });
  return { saved: true };
}

/**
 * The same removal for the neutral page of saved data, which is a plain form (no state to show): a failure goes back to that page with a fixed notice.
 * The removal itself, the order of the checks and the owner are the ones of removeMenuAction
 */
export async function removeSavedMenuAction(formData: FormData) {
  await requireConsentForAction();
  const state = await removeMenuAction({}, formData);
  if (state.error) redirect({ href: `${SAVED_DATA_HREF}?error=remove`, locale: await getLocale() });
}

/**
 * Copies ONE line of the active menu to the log of a day: a plain insert of a food_logs row with `plan_item_id`, built by the same row builder and sent with
 * the same statement as every other log entry. The menu line is never changed (prescribed and performed data stay apart). The line is read with the
 * VISIBLE columns only, so a hidden calorie or macro is never read and the row has null for it. The day must be inside the window of the log (the policy
 * checks it again). The owner is the session
 */
export async function copyMenuLineToLogAction(_previous: CopyState, formData: FormData): Promise<CopyState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const entered = await enter();
  if ("done" in entered) return { error: "unavailable" };
  if ("error" in entered) return { error: entered.error };
  const { userId, visible } = entered;
  // The menu of the day is hidden entirely when calories and macros are both hidden (health reviewer decision 6): a hand made request is refused too
  if (!menuOfTheDayVisible(visible)) return { error: "invalid_line" };

  const lineId = idSchema.safeParse(formData.get("lineId"));
  const day = formData.get("day");
  if (!lineId.success || typeof day !== "string" || !isCalendarDay(day)) return { error: "invalid_input" };

  const supabase = await createClient();
  const profile = await supabase.from("profiles").select("timezone").eq("id", userId).maybeSingle();
  if (profile.error) return { error: "unavailable" };
  const zoneRow = profile.data as { timezone?: unknown } | null;
  const today = typeof zoneRow?.timezone === "string" && isValidTimeZone(zoneRow.timezone) ? dayInTimeZone(zoneRow.timezone) : dayInTimeZone("UTC");
  if (!dayInLogWindow(day, today)) return { error: "day_window" };

  // The line, with its menu: only the visible value columns are named. The menu must be the active one and must already cover the day
  const found = await supabase
    .from("meal_plan_items")
    .select(`${visibleMenuItemColumns(visible)}, meal_plans!inner(status, starts_on, ends_on)`)
    .eq("id", lineId.data)
    .maybeSingle();
  if (found.error) return { error: failure(found.error) === "unavailable" ? "unavailable" : "save_failed" };
  const row = found.data as (Record<string, unknown> & { meal_plans?: unknown }) | null;
  if (!row) return { error: "not_found" };
  const plan = z.object({ status: z.enum(["draft", "active", "finished"]), starts_on: z.string().nullable(), ends_on: z.string().nullable() }).safeParse(Array.isArray(row.meal_plans) ? row.meal_plans[0] : row.meal_plans);
  if (!plan.success || !menuCoversDay(plan.data, day)) return { error: "invalid_line" };
  const columns = Object.fromEntries(Object.entries(row).filter(([key]) => key !== "meal_plans"));
  const line = menuItemReadSchema.safeParse(columns);
  if (!line.success) return { error: "invalid_line" };

  const insertRow = buildPlanLogInsert({ userId, day, line: line.data, visible });
  if (!insertRow) return { error: "invalid_line" };

  const locale = await getLocale();
  try {
    const inserted = await supabase.from("food_logs").insert(insertRow);
    if (inserted.error) {
      // 42501: the policy refused the day (the clock or the time zone moved while the page was open)
      if (inserted.error.code === "42501") return { error: "day_window" };
      // 23514 with the prefix limit_reached: is the cap of 100 entries per day (ADR 0030)
      return { error: failure(inserted.error) };
    }
  } catch {
    return { error: "unavailable" };
  }
  revalidatePath(`/${locale}/app/nutrition/log`);
  redirect({ href: `/app/nutrition/log?day=${day}&copied=1`, locale });
  return { saved: true };
}
