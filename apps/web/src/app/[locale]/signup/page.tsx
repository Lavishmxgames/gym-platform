import { getTranslations } from "next-intl/server";
import { AuthForm } from "@/components/auth-form";
import { Link } from "@/i18n/navigation";

export default async function SignupPage() {
  const t = await getTranslations("Auth");

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">{t("signupTitle")}</h1>
      <AuthForm mode="signup" />
      <p className="text-sm text-neutral-600">
        {t("haveAccount")}{" "}
        <Link href="/login" className="inline-flex min-h-11 items-center underline">
          {t("loginTitle")}
        </Link>
      </p>
    </main>
  );
}
