import { isValidTimeZone, profileRowSchema } from "@gym/shared";
import { getFormatter, getTranslations } from "next-intl/server";
import { EmailForm, PasswordForm } from "@/components/account-forms";
import { EraseForm, ExportForm } from "@/components/account-data-forms";
import { NutritionAccountBlock } from "@/components/nutrition/account-block";
import { OpenOnHash } from "@/components/open-on-hash";
import { ProfileForm } from "@/components/profile-form";
import { SignOutEverywhere } from "@/components/sign-out-everywhere";
import { AccountCard, accountRowLabelClass } from "@/components/ui/account-card";
import { FormMessage } from "@/components/ui/field";
import { ChevronIcon } from "@/components/ui/icons";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { TextLink } from "@/components/ui/text-link";
import { redirect } from "@/i18n/navigation";
import { isRecoverySession } from "@/lib/recovery";
import { requireConsent } from "@/lib/consent-gate";
import { loadNutritionPreferences } from "@/lib/nutrition-preferences";
import { nutritionFeatureEnabled } from "@/lib/nutrition-switch";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ reset?: string; saved?: string }>;
};

// A closed block inside a card: its summary looks like the outline button, 44 px tall, with a chevron that turns when it is open. Royal on paper
const summaryClass = "flex min-h-11 w-full cursor-pointer list-none items-center justify-between gap-3 rounded-full border-2 border-royal px-6 font-semibold text-royal no-underline hover:bg-royal hover:text-surface sm:w-auto sm:self-start [&::-webkit-details-marker]:hidden";

/**
 * My account, one screen with sections (issue 136): the profile and the preferences that the old settings page held, the security of the
 * credentials, the privacy and the data, and the danger zone. The link of a password reset ends here with a session, so the person only has
 * to type the new password. Changes are confirmed with getUser() in the actions. `/app/settings` redirects here.
 */
export default async function AccountPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { reset, saved } = await searchParams;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);

  // Decided here from the verified session, never from the address: `?reset=1` only shows a banner. The action decides
  // again on its own, this only chooses whether to show the field of the current password
  const recovery = await isRecoverySession(supabase, data.user);

  const t = await getTranslations("Account");
  const settings = await getTranslations("Settings");
  const format = await getFormatter();

  // Own row only: the policy of profiles filters it, and the filter by id says the same. A failed read hides the form and the consent line
  const { data: row } = await supabase
    .from("profiles")
    .select("display_name, locale, weight_unit, distance_unit, timezone, hide_weight, privacy_consent_at, privacy_notice_version")
    .eq("id", data.user.id)
    .maybeSingle();
  const parsed = profileRowSchema.safeParse(row);
  // Fails closed (ADR 0030): no row is nutrition off, a read error draws no switch. Only the three flags are read
  // Behind the release switch: with it off nothing is read and the block is not drawn
  const nutrition = nutritionFeatureEnabled() ? await loadNutritionPreferences() : null;

  // A list of time zones that includes the one stored, even if this runtime does not list it, but only when it is a valid name. A stored
  // value that isValidTimeZone refuses (an offset such as +01:00 from before migration 0035) is left out: the action would refuse it
  // when the form is sent, so the person sees the default and picks a real zone
  const timeZones = Intl.supportedValuesOf("timeZone");
  if (parsed.success && !timeZones.includes(parsed.data.timezone) && isValidTimeZone(parsed.data.timezone)) timeZones.unshift(parsed.data.timezone);

  return (
    <Page>
      <OpenOnHash />
      <PageHeader title={t("title")} intro={t("intro")} />
      {reset === "1" ? (
        <>
          <p role="status" className="rounded-2xl border border-gray/25 bg-surface px-4 py-3 text-base text-ink">
            {t("resetBanner")}
          </p>
          {/* Issue 368: first, so it is easy to find. Only the verified session drops the current password, never `?reset=1` */}
          {/* The grid keeps this card as wide as the others */}
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <AccountCard id="change-password" title={t("changePassword")}>
              <PasswordForm askCurrent={!recovery} />
            </AccountCard>
          </div>
        </>
      ) : null}
      {saved === "1" ? (
        <FormMessage tone="success" role="status" size="base">
          {settings("saved")}
        </FormMessage>
      ) : null}

      {parsed.success ? <ProfileForm initial={parsed.data} timeZones={timeZones} email={data.user.email ?? null} /> : <FormMessage tone="error" role="alert">{settings("errors.load_failed")}</FormMessage>}

      {nutrition ? (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <NutritionAccountBlock prefs={nutrition} />
        </div>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <AccountCard id="security" title={t("securityTitle")}>
          {reset === "1" ? null : (
            <details id="change-password" className="group flex flex-col gap-5">
              <summary className={summaryClass}>
                {t("changePassword")}
                <ChevronIcon />
              </summary>
              <div className="pt-5">
                <PasswordForm askCurrent={!recovery} />
              </div>
            </details>
          )}
          <details id="change-email" className="group flex flex-col gap-5">
            <summary className={summaryClass}>
              {t("changeEmail")}
              <ChevronIcon />
            </summary>
            <div className="pt-5">
              <EmailForm current={data.user.email ?? null} />
            </div>
          </details>
          <div className="flex flex-col gap-3 border-t border-gray/25 pt-5">
            <h3 className="text-card font-semibold tracking-tight text-ink">{t("twoFactorTitle")}</h3>
            <p className="text-sm text-gray">{t("twoFactorHelp")}</p>
            <TextLink href="/app/account/two-factor" className="self-start">
              {t("twoFactorOpen")}
            </TextLink>
          </div>
          <SignOutEverywhere />
        </AccountCard>

        <AccountCard id="privacy" title={t("privacyDataTitle")}>
          <div className="flex flex-col gap-0.5 border-b border-gray/25 pb-4">
            <span className={accountRowLabelClass}>{t("whoSeesTitle")}</span>
            <span className="text-base font-medium text-ink">{t("whoSees")}</span>
          </div>
          {parsed.success ? (
            <div className="flex flex-col gap-0.5 border-b border-gray/25 pb-4">
              <span className={accountRowLabelClass}>{t("privacyHelp")}</span>
              <span className="text-base font-medium text-ink">
                {row?.privacy_consent_at && row.privacy_notice_version
                  ? t("consentRecorded", { date: format.dateTime(new Date(row.privacy_consent_at), { dateStyle: "long" }), version: row.privacy_notice_version })
                  : t("consentMissing")}
              </span>
            </div>
          ) : null}
          <div className="flex flex-col gap-4">
            <h3 className="text-card font-semibold tracking-tight text-ink">{t("exportTitle")}</h3>
            <ExportForm />
          </div>
          <TextLink href="/privacy" className="self-start">
            {t("privacyLink")}
          </TextLink>
        </AccountCard>
      </div>

      <section aria-labelledby="delete-title" id="delete" className="flex min-w-0 flex-col gap-5 rounded-3xl border-2 border-dashed border-danger bg-paper p-5 text-ink sm:p-7">
        <h2 id="delete-title" className="text-section font-semibold tracking-tight text-danger">
          {t("deleteTitle")}
        </h2>
        <EraseForm />
      </section>
    </Page>
  );
}
