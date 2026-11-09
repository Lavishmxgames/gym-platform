import { cache } from "react";
import type { ShellPerson } from "@/lib/person-label";
import { createClient } from "@/lib/supabase/server";

/**
 * Reads the name for the avatar. It only reads the own row, through row level security, and any failure gives null: the bar
 * then shows a plain person icon. The pages still ask for the session themselves, this decides nothing about access.
 * Server only: the helpers that draw the avatar are in `person-label.ts`, which the browser can import.
 */
async function readShellPerson(): Promise<ShellPerson | null> {
  try {
    const supabase = await createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return null;
    const { data } = await supabase.from("profiles").select("display_name").eq("id", auth.user.id).maybeSingle();
    return { name: typeof data?.display_name === "string" ? data.display_name : null, email: auth.user.email ?? null };
  } catch {
    return null;
  }
}

/** Deduplicated within a request: the layout and anything else that asks read the row once. It selects `display_name` and nothing about health */
export const loadShellPerson = cache(readShellPerson);
