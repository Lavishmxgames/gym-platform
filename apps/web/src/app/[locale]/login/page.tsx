import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthForm } from "@/components/auth-form";
import { Link } from "@/i18n/navigation";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string }>;
};

export default async function LoginPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { error } = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations("Auth");

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">{t("loginTitle")}</h1>
      {error === "callback" ? <p className="text-sm text-red-700">{t("errors.callback")}</p> : null}
      <AuthForm mode="login" />
      <Link href="/forgot-password" className="inline-flex min-h-11 items-center text-sm underline">
        {t("forgotLink")}
      </Link>
      <p className="text-sm text-neutral-600">
        {t("noAccount")}{" "}
        <Link href="/signup" className="inline-flex min-h-11 items-center underline">
          {t("signupTitle")}
        </Link>
      </p>
    </main>
  );
}
