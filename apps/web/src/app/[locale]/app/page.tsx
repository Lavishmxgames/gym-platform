import { getTranslations, setRequestLocale } from "next-intl/server";
import { signOutAction } from "@/app/actions/auth";
import { Link, redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ locale: string }> };

/**
 * Private area. The redirect here is only a courtesy for people who are not signed in.
 * What they can read is decided by row level security in the database, see ADR 0007.
 */
export default async function PrivateHomePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) {
    redirect({ href: "/login", locale });
    return null;
  }

  const t = await getTranslations("PrivateHome");
  const email = typeof data.claims.email === "string" ? data.claims.email : null;

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-4 p-6">
      <h1 className="text-3xl font-semibold">{t("title")}</h1>
      {email ? (
        <p className="text-neutral-600">
          {t("signedInAs")} {email}
        </p>
      ) : null}
      <nav aria-label={t("navLabel")} className="flex flex-wrap items-center gap-x-4 text-sm">
        <Link href="/app/programs" className="inline-flex min-h-11 items-center underline">
          {t("programs")}
        </Link>
        <Link href="/app/log" className="inline-flex min-h-11 items-center underline">
          {t("workouts")}
        </Link>
        <Link href="/app/progress" className="inline-flex min-h-11 items-center underline">
          {t("progress")}
        </Link>
        <Link href="/app/check-in" className="inline-flex min-h-11 items-center underline">
          {t("checkIn")}
        </Link>
        <Link href="/app/maxes" className="inline-flex min-h-11 items-center underline">
          {t("maxes")}
        </Link>
        <Link href="/app/account" className="inline-flex min-h-11 items-center underline">
          {t("account")}
        </Link>
        <Link href="/app/settings" className="inline-flex min-h-11 items-center underline">
          {t("settings")}
        </Link>
        <form action={signOutAction}>
          <button type="submit" className="min-h-11 rounded border border-neutral-500 px-4 py-2">
            {t("signOut")}
          </button>
        </form>
      </nav>
    </main>
  );
}
