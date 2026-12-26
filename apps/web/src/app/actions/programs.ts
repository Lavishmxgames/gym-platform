"use server";

import {
  activateProgramInputSchema,
  activationProgramRowSchema,
  buildProgramPlan,
  dayInTimeZone,
  isValidTimeZone,
  planSlugs,
  programInputSchema,
  programPlanPayload,
  programStartProblem,
} from "@gym/shared";
import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { programFailure } from "@/lib/program-failure";
import { assertConsent, requireConsentForAction } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";

export type ProgramState = {
  error?: "consent_required" | "invalid_input" | "template_unavailable" | "limit_reached" | "rate_limited" | "invalid_group" | "value_out_of_range" | "save_failed" | "unavailable";
};

const idSchema = z.uuid();

/** See `programFailure` in lib/program-failure.ts for how a database error becomes a message */
const failure = (error: { code?: string | undefined; message?: string | undefined }): NonNullable<ProgramState["error"]> => programFailure(error);

/**
 * Creates a program for the signed in person, from a template or empty. The whole program is built by the
 * database function `create_program` in one transaction: either all of it exists or none of it. The function runs
 * as the person, so the owner is always them, the origin is manual and row level security and the caps apply
 * to every row. Nothing in the form can change that.
 */
export async function createProgramAction(_previous: ProgramState, formData: FormData): Promise<ProgramState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const parsed = programInputSchema.safeParse({
    name: formData.get("name"),
    goal: formData.get("goal"),
    template: formData.get("template"),
  });
  if (!parsed.success) return { error: "invalid_input" };
  const input = parsed.data;
  const locale = await getLocale();

  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    redirect({ href: "/login", locale });
    return {};
  }

  const plan = buildProgramPlan(input.template, locale === "en" ? "en" : "es");
  const slugs = planSlugs(plan);

  // Exercises come from the public library, a plan that needs one that is missing is not created
  const exerciseIds = new Map<string, string>();
  if (slugs.length > 0) {
    const { data, error } = await supabase.from("exercises").select("id, slug").eq("is_public", true).in("slug", slugs);
    if (error) return { error: failure(error) };
    for (const row of data ?? []) {
      if (typeof row.id === "string" && typeof row.slug === "string") exerciseIds.set(row.slug, row.id);
    }
    if (slugs.some((slug) => !exerciseIds.has(slug))) return { error: "template_unavailable" };
  }

  // A plan that fails validation is a bug of ours and not an outage: nothing is sent, and nothing is logged
  let payload: ReturnType<typeof programPlanPayload>;
  try {
    payload = programPlanPayload(plan, exerciseIds);
  } catch {
    return { error: "save_failed" };
  }

  let programId: unknown;
  try {
    const { data, error } = await supabase.rpc("create_program", {
      p_name: input.name,
      p_goal: input.goal,
      p_plan: payload,
    });
    if (error) return { error: failure(error) };
    programId = data;
  } catch {
    // The request never got an answer, so the database may or may not have the program: the list shows the truth
    return { error: "unavailable" };
  }
  const created = idSchema.safeParse(programId);
  if (!created.success) return { error: "save_failed" };

  revalidatePath(`/${locale}/app/programs`);
  redirect({ href: `/app/programs/${created.data}`, locale });
  return {};
}

export async function deleteProgramAction(formData: FormData): Promise<void> {
  await requireConsentForAction();
  const programId = idSchema.safeParse(formData.get("programId"));
  if (!programId.success) return;

  const locale = await getLocale();
  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    redirect({ href: "/login", locale });
    return;
  }

  // Only the owner removes it, for anyone else no row matches
  const { data, error } = await supabase.from("programs").delete().eq("id", programId.data).eq("user_id", auth.user.id).select("id");
  if (error || !Array.isArray(data) || data.length !== 1) {
    redirect({ href: "/app/programs?error=delete_failed", locale });
    return;
  }
  revalidatePath(`/${locale}/app/programs`);
  redirect({ href: "/app/programs", locale });
}

export type ActivationState = {
  error?: "consent_required" | "invalid_input" | "session" | "out_of_window" | "program_finished" | "not_found" | "conflict" | "save_failed" | "unavailable";
  saved?: boolean;
};

/**
 * The database answers with a code and a message that starts with a word: `start_out_of_window`, `program_finished`,
 * `program_not_found`. Anything else is a save that failed, and an empty code or a 5xx code is an outage.
 */
function activationFailure(error: { code?: string | undefined; message?: string | undefined }): NonNullable<ActivationState["error"]> {
  if (!error.code || error.code.startsWith("5")) return "unavailable";
  const message = typeof error.message === "string" ? error.message : "";
  if (error.code === "42501" && message.startsWith("not signed in")) return "session";
  if (error.code === "P0002") return "not_found";
  if (error.code === "23505") return "conflict";
  if (error.code === "23514" && message.startsWith("start_out_of_window")) return "out_of_window";
  if (error.code === "23514" && message.startsWith("program_finished")) return "program_finished";
  if (error.code === "23514" && message.startsWith("invalid_input")) return "invalid_input";
  return "save_failed";
}

function refresh(locale: string, programId: string) {
  revalidatePath(`/${locale}/app/programs`);
  revalidatePath(`/${locale}/app/programs/${programId}`);
  revalidatePath(`/${locale}/app`);
}

/**
 * Makes a program the active one with a start date. The database function `activate_program` does it in one transaction:
 * it finishes the program that was active, so switching never fails, and it checks the owner (the caller), the state and
 * the window of the start date again. The check here only gives a clear answer without a round trip. Nothing about the
 * program or the person travels in an address, the form is sent by POST.
 */
export async function activateProgramAction(_previous: ActivationState, formData: FormData): Promise<ActivationState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const parsed = activateProgramInputSchema.safeParse({ programId: formData.get("programId"), startsOn: formData.get("startsOn") });
  if (!parsed.success) return { error: "invalid_input" };
  const input = parsed.data;
  const locale = await getLocale();

  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    redirect({ href: "/login", locale });
    return {};
  }

  // Today in the time zone of the person, UTC when the profile has none that works, the same rule as the dashboard
  const profile = await supabase.from("profiles").select("timezone").eq("id", auth.user.id).maybeSingle();
  if (profile.error) return { error: "unavailable" };
  const timezone = (profile.data as { timezone?: unknown } | null)?.timezone;
  const zone = typeof timezone === "string" && isValidTimeZone(timezone) ? timezone : "UTC";
  // How far back the start may go depends on the weeks of the program. The owner is in the query, as on the pages
  const program = await supabase.from("programs").select("program_weeks(week_number)").eq("id", input.programId).eq("user_id", auth.user.id).maybeSingle();
  if (program.error) return { error: "unavailable" };
  if (!program.data) return { error: "not_found" };
  const row = activationProgramRowSchema.safeParse(program.data);
  if (!row.success) return { error: "unavailable" };
  if (programStartProblem(input.startsOn, dayInTimeZone(zone), row.data.program_weeks.length) !== null) return { error: "out_of_window" };

  try {
    const { error } = await supabase.rpc("activate_program", { p_program: input.programId, p_starts_on: input.startsOn });
    if (error) return { error: activationFailure(error) };
  } catch {
    // The request never got an answer: the page shows the truth after a refresh
    return { error: "unavailable" };
  }
  refresh(locale, input.programId);
  return { saved: true };
}

/** Finishes a program of the signed in person. Finishing a finished one changes nothing, so a second click is harmless. */
export async function finishProgramAction(_previous: ActivationState, formData: FormData): Promise<ActivationState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const programId = idSchema.safeParse(formData.get("programId"));
  if (!programId.success) return { error: "invalid_input" };
  const locale = await getLocale();

  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    redirect({ href: "/login", locale });
    return {};
  }

  try {
    const { error } = await supabase.rpc("finish_program", { p_program: programId.data });
    if (error) return { error: activationFailure(error) };
  } catch {
    return { error: "unavailable" };
  }
  refresh(locale, programId.data);
  return { saved: true };
}
