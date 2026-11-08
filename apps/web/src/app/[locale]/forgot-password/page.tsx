import { getTranslations } from "next-intl/server";
import { AccessLayout } from "@/components/access-layout";
import { ForgotPasswordForm } from "@/components/forgot-password-form";
import { Link } from "@/i18n/navigation";

export default async function ForgotPasswordPage() {
  const t = await getTranslations("Auth");

  return (
    <AccessLayout screen="forgot" title={t("forgotTitle")}>
      <p className="text-base text-gray">{t("forgotHelp")}</p>
      <ForgotPasswordForm />
      <Link href="/login" className="inline-flex min-h-11 items-center self-start text-base font-semibold">
        {t("backToLogin")}
      </Link>
    </AccessLayout>
  );
}
