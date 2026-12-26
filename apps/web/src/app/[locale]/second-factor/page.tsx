import { getTranslations } from "next-intl/server";
import { AccessLayout } from "@/components/access-layout";
import { SecondFactorForm } from "@/components/second-factor-form";
import { redirect } from "@/i18n/navigation";
import { afterChallengePath, aalOf, verifiedTotpFactors } from "@/lib/second-factor";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ next?: string }> };

/**
 * The code after the password (issue 130, ADR 0041). It lives outside /app, so the layout of the app that sends people here never loops on it.
 * Without a session it goes to login. A person with no verified factor, or one who already passed it, goes on to the app. The page decides
 * nothing about access: the database asks for aal2 on the coach and admin paths, this only gives the person the way to get it.
 */
export default async function SecondFactorPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { next } = await searchParams;
  const target = afterChallengePath(next);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  const claims = await supabase.auth.getClaims().catch(() => ({ data: null }));
  if (verifiedTotpFactors(data.user).length === 0 || aalOf(claims.data?.claims) === "aal2") {
    redirect({ href: target, locale });
    return null;
  }

  const t = await getTranslations("SecondFactor");
  return (
    <AccessLayout screen="secondFactor" title={t("title")}>
      <SecondFactorForm next={target} />
    </AccessLayout>
  );
}
