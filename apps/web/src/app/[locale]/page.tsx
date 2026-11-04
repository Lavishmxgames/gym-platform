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
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-4 p-6">
      <h1 className="text-3xl font-semibold">{t("title")}</h1>
      <p className="text-neutral-600">{t("phase")}</p>
      <nav className="flex gap-4 text-sm">
        <Link href="/login" className="underline">
          {t("login")}
        </Link>
        <Link href="/signup" className="underline">
          {t("signup")}
        </Link>
      </nav>
      <LocaleSwitcher />
    </main>
  );
}
