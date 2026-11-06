"use server";

import { buildProgramPlan, planSlugs, programInputSchema, programPlanPayload } from "@gym/shared";
import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

export type ProgramState = {
  error?: "invalid_input" | "template_unavailable" | "limit_reached" | "value_out_of_range" | "save_failed" | "unavailable";
};

const idSchema = z.uuid();

/**
 * A network failure often comes with an empty code, and a 5xx code means the service is down. The code 23514 is a
 * check violation and has two causes: a cap of the database (the message starts with "limit_reached:") and a value
 * outside its range (a plain CHECK violation). The person must be told which one, to remove something or to fix a number.
 */
function failure(error: { code?: string | undefined; message?: string | undefined }): NonNullable<ProgramState["error"]> {
  if (!error.code || error.code.startsWith("5")) return "unavailable";
  if (error.code !== "23514") return "save_failed";
  return typeof error.message === "string" && error.message.startsWith("limit_reached:") ? "limit_reached" : "value_out_of_range";
}

/**
 * Creates a program for the signed in person, from a template or empty. The whole program is built by the
 * database function `create_program` in one transaction: either all of it exists or none of it. The function runs
 * as the person, so the owner is always them, the origin is manual and row level security and the caps apply
 * to every row. Nothing in the form can change that.
 */
export async function createProgramAction(_previous: ProgramState, formData: FormData): Promise<ProgramState> {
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
