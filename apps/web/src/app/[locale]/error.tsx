"use client";

import { useTranslations } from "next-intl";

/**
 * Shown when a page cannot load its data, for example during an outage. It says what happened in plain
 * words and offers to try again. It never shows the error itself, it can carry details of the system.
 */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("ErrorPage");

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="text-sm text-neutral-600">{t("body")}</p>
      <button type="button" onClick={reset} className="min-h-11 self-start rounded bg-neutral-900 px-4 py-2 text-white">
        {t("retry")}
      </button>
    </main>
  );
}
