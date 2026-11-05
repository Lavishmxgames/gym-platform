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
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-4 p-6">
      <h1 className="text-3xl font-semibold">{t("title")}</h1>
      {email ? (
        <p className="text-neutral-600">
          {t("signedInAs")} {email}
        </p>
      ) : null}
      <nav className="flex items-center gap-4 text-sm">
        <Link href="/app/programs" className="underline">
          {t("programs")}
        </Link>
        <Link href="/app/log" className="underline">
          {t("workouts")}
        </Link>
        <Link href="/app/progress" className="underline">
          {t("progress")}
        </Link>
        <Link href="/app/check-in" className="underline">
          {t("checkIn")}
        </Link>
        <Link href="/app/maxes" className="underline">
          {t("maxes")}
        </Link>
        <Link href="/app/account" className="underline">
          {t("account")}
        </Link>
        <Link href="/app/settings" className="underline">
          {t("settings")}
        </Link>
        <form action={signOutAction}>
          <button type="submit" className="rounded border border-neutral-300 px-4 py-2">
            {t("signOut")}
          </button>
        </form>
      </nav>
    </main>
  );
}
