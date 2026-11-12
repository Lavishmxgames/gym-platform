import { getTranslations } from "next-intl/server";
import { AccessLayout } from "@/components/access-layout";
import { AuthForm } from "@/components/auth-form";
import { Link } from "@/i18n/navigation";

export default async function SignupPage() {
  const t = await getTranslations("Auth");

  return (
    <AccessLayout screen="signup" title={t("signupTitle")}>
      <p className="text-base">{t("signupInviteOnly")}</p>
      <AuthForm mode="signup" />
      <p className="text-base text-gray">
        {t("haveAccount")}{" "}
        <Link href="/login" className="inline-flex min-h-11 items-center font-semibold">
          {t("loginTitle")}
        </Link>
      </p>
    </AccessLayout>
  );
}
