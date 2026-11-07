import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { EmailForm, PasswordForm } from "@/components/account-forms";
import { EraseForm, ExportForm } from "@/components/account-data-forms";
import { Link, redirect } from "@/i18n/navigation";
import { isRecoverySession } from "@/lib/recovery";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ reset?: string }>;
};

/**
 * Credentials of the signed in person: a new password and a new email. The link of a password reset ends here with
 * a session, so the person only has to type the new password. Changes are confirmed with getUser() in the actions.
 */
export default async function AccountPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { reset } = await searchParams;
  setRequestLocale(locale);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    redirect({ href: "/login", locale });
    return null;
  }

  // Decided here from the verified session, never from the address: `?reset=1` only shows a banner. The action decides
  // again on its own, this only chooses whether to show the field of the current password
  const recovery = await isRecoverySession(supabase, data.user);

  const t = await getTranslations("Account");
  const format = await getFormatter();

  // Own row only: the policy of profiles filters it, and the filter by id says the same. A failed read just hides the line
  const { data: profile } = await supabase
    .from("profiles")
    .select("privacy_consent_at, privacy_notice_version")
    .eq("id", data.user.id)
    .maybeSingle();

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-md flex-col gap-8 p-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      {reset === "1" ? <p className="rounded border border-neutral-500 px-4 py-3 text-sm">{t("resetBanner")}</p> : null}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">{t("passwordTitle")}</h2>
        <PasswordForm askCurrent={!recovery} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">{t("emailTitle")}</h2>
        <p className="text-xs text-neutral-600">{t("emailHelp")}</p>
        <EmailForm current={data.user.email ?? null} />
      </section>

      <section aria-labelledby="privacy-title" className="flex flex-col gap-3">
        <h2 id="privacy-title" className="text-lg font-medium">
          {t("privacyTitle")}
        </h2>
        <p className="text-xs text-neutral-600">{t("privacyHelp")}</p>
        {profile ? (
          <p className="text-sm">
            {profile.privacy_consent_at && profile.privacy_notice_version
              ? t("consentRecorded", {
                  date: format.dateTime(new Date(profile.privacy_consent_at), { dateStyle: "long" }),
                  version: profile.privacy_notice_version,
                })
              : t("consentMissing")}
          </p>
        ) : null}
        <Link href="/privacy" className="inline-flex min-h-11 items-center text-sm underline">
          {t("privacyLink")}
        </Link>
      </section>

      <section aria-labelledby="export-title" className="flex flex-col gap-3">
        <h2 id="export-title" className="text-lg font-medium">
          {t("exportTitle")}
        </h2>
        <ExportForm />
      </section>

      <section aria-labelledby="delete-title" className="flex flex-col gap-3 rounded border border-red-800 p-4">
        <h2 id="delete-title" className="text-lg font-medium text-red-800">
          {t("deleteTitle")}
        </h2>
        <EraseForm />
      </section>

      <Link href="/app" className="inline-flex min-h-11 items-center text-sm underline">
        {t("back")}
      </Link>
    </main>
  );
}
