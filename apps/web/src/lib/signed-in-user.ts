import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

/** The person of a write action, confirmed with getUser() (it asks Supabase, not only the token). No valid session sends the person to log in and gives null */
export async function signedInUserId(): Promise<string | null> {
  const supabase = await createClient();
  const { data: auth, error } = await supabase.auth.getUser();
  if (error || !auth.user) {
    redirect({ href: "/login", locale: await getLocale() });
    return null;
  }
  return auth.user.id;
}
