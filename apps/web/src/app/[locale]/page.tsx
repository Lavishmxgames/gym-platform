import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Link } from "@/i18n/navigation";

type Props = { params: Promise<{ locale: string }> };

export default function HomePage({ params }: Props) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations("Home");

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-4 p-6">
      <h1 className="text-3xl font-semibold">{t("title")}</h1>
      <p className="text-neutral-600">{t("phase")}</p>
      <nav aria-label={t("navLabel")} className="flex flex-wrap gap-x-4 text-sm">
        <Link href="/login" className="inline-flex min-h-11 items-center underline">
          {t("login")}
        </Link>
        <Link href="/signup" className="inline-flex min-h-11 items-center underline">
          {t("signup")}
        </Link>
        <Link href="/privacy" className="inline-flex min-h-11 items-center underline">
          {t("privacyLink")}
        </Link>
      </nav>
      <LocaleSwitcher />
    </main>
  );
}
