import { profileRowSchema } from "@gym/shared";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ProfileForm } from "@/components/profile-form";
import { Link, redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ saved?: string }>;
};

/** Settings of the signed in person. The row comes back through row level security, only their own. */
export default async function SettingsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { saved } = await searchParams;
  setRequestLocale(locale);

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }

  const { data } = await supabase
    .from("profiles")
    .select("display_name, locale, weight_unit, distance_unit, timezone")
    .eq("id", auth.user.id)
    .maybeSingle();
  const parsed = profileRowSchema.safeParse(data);

  const t = await getTranslations("Settings");
  // A list of time zones that always includes the one stored, even if this runtime does not list it
  const timeZones = Intl.supportedValuesOf("timeZone");
  if (parsed.success && !timeZones.includes(parsed.data.timezone)) timeZones.unshift(parsed.data.timezone);

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      {parsed.success ? (
        <ProfileForm initial={parsed.data} timeZones={timeZones} saved={saved === "1"} />
      ) : (
        <p className="text-sm text-red-700">{t("errors.load_failed")}</p>
      )}
      <Link href="/app" className="inline-flex min-h-11 items-center text-sm underline">
        {t("back")}
      </Link>
    </main>
  );
}
