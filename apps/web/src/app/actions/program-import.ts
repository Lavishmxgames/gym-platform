"use server";

import { prepareImport, PROGRAM_IMPORT_MAX_BYTES, type Decisions } from "@gym/shared";
import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { CATALOG_COLUMNS, CATALOG_LIMIT, toCatalog } from "@/lib/import-catalog";
import { programFailure } from "@/lib/program-failure";
import { assertConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";

// Saves a routine file as a DRAFT program (issue 140, part A, ADR 0016). The file is read again here, on the server: what the
// screen showed is a preview and never a source of truth. The write is one call to the database function `create_program`,
// as the signed in person, so the owner, the status and the origin are not decided by the file or by the form.

export type ImportState = {
  error?: "consent_required" | "invalid_input" | "catalog_too_large" | "invalid_file" | "unresolved" | "too_large" | "conflict" | "limit_reached" | "rate_limited" | "invalid_group" | "value_out_of_range" | "save_failed" | "unavailable";
};

const decisionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("use"), exerciseId: z.uuid() }),
  z.object({ action: z.literal("create") }),
]);

const inputSchema = z.object({
  file: z.string().min(1).max(PROGRAM_IMPORT_MAX_BYTES),
  // The decisions of the person for the exercises that are not in the library, as JSON, by the key of the exercise
  decisions: z
    .string()
    .max(100_000)
    .transform((value, ctx) => {
      try {
        return JSON.parse(value) as unknown;
      } catch {
        ctx.addIssue({ code: "custom", message: "not json" });
        return z.NEVER;
      }
    })
    .pipe(z.record(z.string().max(140), decisionSchema).refine((record) => Object.keys(record).length <= 400)),
});

const idSchema = z.uuid();

export async function importProgramAction(_previous: ImportState, formData: FormData): Promise<ImportState> {
  const refusal = await assertConsent();
  if (refusal) return { error: refusal };
  const parsed = inputSchema.safeParse({ file: formData.get("file"), decisions: formData.get("decisions") ?? "{}" });
  if (!parsed.success) return { error: "invalid_input" };
  const locale = (await getLocale()) === "en" ? "en" : "es";

  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    redirect({ href: "/login", locale });
    return {};
  }

  // The library the person can see, read with their session: public exercises and their own, nothing else
  const library = await supabase.from("exercises").select(CATALOG_COLUMNS).order("slug").limit(CATALOG_LIMIT);
  if (library.error) return { error: programFailure(library.error) };
  // A read that stopped at its limit may miss an exercise that exists, and it would be offered as new: refuse instead
  if (Array.isArray(library.data) && library.data.length >= CATALOG_LIMIT) return { error: "catalog_too_large" };
  let catalog: ReturnType<typeof toCatalog>;
  try {
    catalog = toCatalog(library.data, auth.user.id);
  } catch {
    return { error: "save_failed" };
  }

  const prepared = prepareImport(parsed.data.file, locale, catalog, parsed.data.decisions as Decisions);
  if (!prepared.ok) {
    if (prepared.reason === "invalid_file") return { error: "invalid_file" };
    if (prepared.reason === "unresolved") return { error: "unresolved" };
    if (prepared.reason === "too_large") return { error: "too_large" };
    return { error: "save_failed" };
  }

  let programId: unknown;
  try {
    const { data, error } = await supabase.rpc("create_program", { p_name: prepared.name, p_goal: prepared.goal, p_plan: prepared.payload });
    if (error) return { error: error.code === "23505" ? "conflict" : programFailure(error) };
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
