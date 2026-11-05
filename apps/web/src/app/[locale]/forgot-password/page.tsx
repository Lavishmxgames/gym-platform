import { getTranslations, setRequestLocale } from "next-intl/server";
import { ForgotPasswordForm } from "@/components/forgot-password-form";
import { Link } from "@/i18n/navigation";

type Props = { params: Promise<{ locale: string }> };

export default async function ForgotPasswordPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Auth");

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">{t("forgotTitle")}</h1>
      <p className="text-sm text-neutral-600">{t("forgotHelp")}</p>
      <ForgotPasswordForm />
      <Link href="/login" className="inline-flex min-h-11 items-center text-sm underline">
        {t("backToLogin")}
      </Link>
    </main>
  );
}
