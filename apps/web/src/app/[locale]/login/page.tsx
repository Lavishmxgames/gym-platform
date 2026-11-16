import { getTranslations } from "next-intl/server";
import { AccessLayout } from "@/components/access-layout";
import { AuthForm } from "@/components/auth-form";
import { Link } from "@/i18n/navigation";
import { parseCallbackFailure } from "@/lib/callback-failure";
import { isSignedOutEverywhere } from "@/lib/signed-out-notice";

type Props = { searchParams: Promise<{ error?: string; signedout?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const { error, signedout } = await searchParams;
  const t = await getTranslations("Auth");
  // The value comes from the address, only the ones the callback can produce are believed
  const failure = parseCallbackFailure(error);

  return (
    <AccessLayout screen="login" title={t("loginTitle")}>
      {failure ? (
        <p role="alert" className="text-base text-red-800">
          {t(`errors.${failure}`)}
        </p>
      ) : null}
      {isSignedOutEverywhere(signedout) ? (
        <p role="status" className="text-base text-ink">
          {t("signedOutEverywhere")}
        </p>
      ) : null}
      <AuthForm mode="login" />
      <div className="flex flex-col gap-1">
        <Link href="/forgot-password" className="inline-flex min-h-11 items-center text-base font-semibold">
          {t("forgotLink")}
        </Link>
        <p className="text-base text-gray">
          {t("noAccount")}{" "}
          <Link href="/signup" className="inline-flex min-h-11 items-center font-semibold">
            {t("signupTitle")}
          </Link>
        </p>
      </div>
    </AccessLayout>
  );
}
