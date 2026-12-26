import { MAX_VERIFIED_FACTORS, RECOMMENDED_FACTORS, requiresSecondFactor, roleSchema } from "@gym/shared";
import { getFormatter, getTranslations } from "next-intl/server";
import { RemoveFactor } from "@/components/remove-factor";
import { TwoFactorEnroll } from "@/components/two-factor-enroll";
import { AccountCard } from "@/components/ui/account-card";
import { FormMessage } from "@/components/ui/field";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { TextLink } from "@/components/ui/text-link";
import { redirect } from "@/i18n/navigation";
import { requireConsent } from "@/lib/consent-gate";
import { verifiedTotpFactors } from "@/lib/second-factor";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ enrolled?: string; removed?: string }>;
};

type ListedFactor = { id: string; friendly_name?: unknown; created_at?: unknown };

/**
 * The second factor in My account (issue 130, ADR 0041). It lists the authenticator apps of the signed in person, lets them add one (QR and
 * secret, then a code) and remove one (with a question first). Coach and admin are told that their role needs it. The page decides nothing
 * about access: the database asks for aal2 on the coach and admin paths. The list comes from the user that getUser() returned, so it is the
 * own one. The role is read from the own profile row only to choose the wording.
 */
export default async function TwoFactorPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { enrolled, removed } = await searchParams;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);

  const t = await getTranslations("TwoFactor");
  const format = await getFormatter();
  const { data: row } = await supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
  const role = roleSchema.safeParse(row?.role);
  const required = role.success && requiresSecondFactor(role.data);

  const factors = verifiedTotpFactors(data.user) as ListedFactor[];
  const full = factors.length >= MAX_VERIFIED_FACTORS;

  return (
    <Page>
      <PageHeader title={t("title")} intro={t("intro")} />
      {enrolled === "1" ? (
        <FormMessage tone="success" role="status" size="base">
          {t("enrolled")}
        </FormMessage>
      ) : null}
      {removed === "1" ? (
        <FormMessage tone="success" role="status" size="base">
          {t("removed")}
        </FormMessage>
      ) : null}
      {required ? (
        <p role="status" className="rounded-2xl border border-gray/25 bg-surface px-4 py-3 text-base text-ink">
          {factors.length === 0 ? t("required") : t("requiredOn")}
        </p>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <AccountCard id="two-factor-apps" title={t("factorsTitle")}>
          <p className="text-base text-ink">{factors.length === 0 ? t("statusOff") : t("statusOn", { count: factors.length })}</p>
          {factors.length === 0 ? (
            <p className="text-base text-gray">{t("factorsEmpty")}</p>
          ) : (
            <ul className="flex flex-col gap-4">
              {factors.map((factor) => {
                const name = typeof factor.friendly_name === "string" && factor.friendly_name !== "" ? factor.friendly_name : "Authenticator";
                const added = typeof factor.created_at === "string" && !Number.isNaN(Date.parse(factor.created_at)) ? format.dateTime(new Date(factor.created_at), { dateStyle: "long" }) : null;
                return (
                  <li key={factor.id} className="flex flex-col gap-2 border-b border-gray/25 pb-4">
                    <span className="text-base font-medium break-words text-ink">{name}</span>
                    {added ? <span className="text-sm text-gray">{t("addedOn", { date: added })}</span> : null}
                    <RemoveFactor factorId={factor.id} name={name} />
                  </li>
                );
              })}
            </ul>
          )}
          {factors.length > 0 && factors.length < RECOMMENDED_FACTORS ? <p className="text-base text-gray">{t("backupHint")}</p> : null}
        </AccountCard>

        {full ? null : (
          <AccountCard id="two-factor-add" title={t("addTitle")}>
            <TwoFactorEnroll />
          </AccountCard>
        )}
      </div>

      <TextLink href="/app/account" className="self-start">
        {t("backLink")}
      </TextLink>
    </Page>
  );
}
