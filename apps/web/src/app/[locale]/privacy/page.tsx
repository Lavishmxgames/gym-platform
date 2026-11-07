import { PRIVACY_FACTS, PRIVACY_NOTICE_UPDATED, PRIVACY_NOTICE_VERSION, privacySectionOrder, type PrivacySection } from "@gym/shared";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { headers } from "next/headers";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Link } from "@/i18n/navigation";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Privacy" });
  return { title: t("metaTitle") };
}

const range = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => `${prefix}${index + 1}` as const);

/** The keys of each list, in the order they are shown. The messages tests check that both languages have them all. */
const LISTS = {
  data: range("data", 7),
  see: range("see", 4),
  share: range("share", 2),
  cookies: range("cookies", 1),
  retention: [...range("retention", 4), "backups"],
  outside: range("outside", 4),
  mx: range("mx", 7),
  eu: range("eu", 8),
} as const;

/**
 * Public privacy notice of the pilot (issue 104, ADR 0012). It needs no session and reads no personal data. The only
 * request data it uses is the country header of the host, to choose which legal section comes first: both are always shown.
 * Facts we do not have yet come from packages/shared/src/privacy.ts as visible markers, never from the messages.
 */
export default async function PrivacyPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Privacy");
  const order = privacySectionOrder((await headers()).get("x-vercel-ip-country"));

  const values = { ...PRIVACY_FACTS, version: PRIVACY_NOTICE_VERSION, date: PRIVACY_NOTICE_UPDATED };
  // The keys come from the lists above and the messages tests check that both languages define them, so the typed keys of t are not needed here
  const say = t as unknown as (key: string, values?: Record<string, string>) => string;
  const list = (keys: readonly string[]) => (
    <ul className="flex list-disc flex-col gap-2 pl-5 text-sm">
      {keys.map((key) => (
        <li key={key}>{say(key, values)}</li>
      ))}
    </ul>
  );

  const legal: Record<PrivacySection, { id: string; title: string; applies: string; keys: readonly string[] }> = {
    mx: { id: "mexico", title: t("mxTitle"), applies: t("mxApplies"), keys: LISTS.mx },
    eu: { id: "eu", title: t("euTitle"), applies: t("euApplies"), keys: LISTS.eu },
  };

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-2xl flex-col gap-8 p-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-neutral-600">{t("versionLine", values)}</p>
      </header>

      <section aria-labelledby="review-title" className="flex flex-col gap-2 rounded border border-neutral-500 p-4">
        <h2 id="review-title" className="text-lg font-medium">
          {t("reviewTitle")}
        </h2>
        {list(["review1", "review2", "review3"])}
      </section>

      <section aria-labelledby="who-title" className="flex flex-col gap-2">
        <h2 id="who-title" className="text-lg font-medium">
          {t("whoTitle")}
        </h2>
        {list(["whoController", "whoContact"])}
        <p className="text-sm">{t("commonIntro")}</p>
      </section>

      <section aria-labelledby="data-title" className="flex flex-col gap-2">
        <h2 id="data-title" className="text-lg font-medium">
          {t("dataTitle")}
        </h2>
        <p className="text-sm">{t("dataIntro")}</p>
        {list(LISTS.data)}
      </section>

      <section aria-labelledby="see-title" className="flex flex-col gap-2">
        <h2 id="see-title" className="text-lg font-medium">
          {t("seeTitle")}
        </h2>
        {list(LISTS.see)}
      </section>

      <section aria-labelledby="share-title" className="flex flex-col gap-2">
        <h2 id="share-title" className="text-lg font-medium">
          {t("shareTitle")}
        </h2>
        {list(LISTS.share)}
      </section>

      <section aria-labelledby="cookies-title" className="flex flex-col gap-2">
        <h2 id="cookies-title" className="text-lg font-medium">
          {t("cookiesTitle")}
        </h2>
        {list(LISTS.cookies)}
      </section>

      <section aria-labelledby="retention-title" className="flex flex-col gap-2">
        <h2 id="retention-title" className="text-lg font-medium">
          {t("retentionTitle")}
        </h2>
        {list(LISTS.retention)}
      </section>

      <section aria-labelledby="outside-title" className="flex flex-col gap-2">
        <h2 id="outside-title" className="text-lg font-medium">
          {t("outsideTitle")}
        </h2>
        {list(LISTS.outside)}
      </section>

      {order.map((name) => {
        const section = legal[name];
        return (
          <section key={name} id={section.id} aria-labelledby={`${section.id}-title`} className="flex flex-col gap-2 rounded border border-neutral-500 p-4">
            <h2 id={`${section.id}-title`} className="text-lg font-medium">
              {section.title}
            </h2>
            <p className="text-sm font-medium">{section.applies}</p>
            {list(section.keys)}
          </section>
        );
      })}

      <nav aria-label={t("title")} className="flex flex-wrap items-center gap-x-4">
        <Link href="/" className="inline-flex min-h-11 items-center text-sm underline">
          {t("back")}
        </Link>
        <LocaleSwitcher />
      </nav>
    </main>
  );
}
