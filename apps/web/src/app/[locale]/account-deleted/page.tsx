import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";
import { Link } from "@/i18n/navigation";

type Props = { params: Promise<{ locale: string }> };

/** Where the person lands after erasing their account. Public: it shows no data and asks nothing from the session. */
export default function AccountDeletedPage({ params }: Props) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations("AccountDeleted");

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p role="status">{t("body")}</p>
      <Link href="/" className="inline-flex min-h-11 items-center underline">
        {t("home")}
      </Link>
    </main>
  );
}
