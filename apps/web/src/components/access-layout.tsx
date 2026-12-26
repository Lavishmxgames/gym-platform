import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Link } from "@/i18n/navigation";

// The shared layout of the public access screens (log in, sign up, forgot password, account deleted), see ADR 0014.
// Every new access screen uses it. From 1024 px it is a split screen, below it a navy band on top and the form under it.
// Calm on purpose: no motion here. No `style=` attribute, so the CSP of ADR 0008 holds.

export type AccessScreen = "login" | "signup" | "forgot" | "deleted" | "secondFactor";

const TITLE_ID = "access-title";

/**
 * The page of an access screen. `title` is the one h1. The headline of the navy panel is a paragraph styled as a
 * heading, so the outline of the page keeps a single heading.
 */
export function AccessLayout({ screen, title, children }: { screen: AccessScreen; title: string; children: ReactNode }) {
  const t = useTranslations("Access");
  const home = useTranslations("Home");

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-2">
      <header className="on-dark relative flex flex-col gap-5 overflow-hidden bg-navy px-6 pb-8 pt-7 text-surface sm:px-10 lg:min-h-screen lg:justify-between lg:gap-10 lg:px-16 lg:py-14">
        {/* Decoration is aria-hidden. Under light text only royal blue: the sky circle sits in the corner, right of the 460 px text column, and hides below 1280 px, see ADR 0014 */}
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-20 size-60 rounded-full bg-royal lg:-bottom-32 lg:-right-36 lg:top-auto lg:size-[460px]" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-10 size-40 rounded-full bg-sky max-xl:hidden" />
        <Link href="/" className="relative inline-flex min-h-11 items-center self-start font-display text-xl font-bold tracking-tight text-surface no-underline hover:text-surface lg:text-2xl">
          {home("title")}
        </Link>
        <div className="relative flex max-w-[300px] flex-col gap-3 lg:max-w-[460px] lg:gap-5">
          <p className="text-sm font-semibold uppercase tracking-[0.14em] text-sky max-lg:hidden">{t("eyebrow")}</p>
          <p className="font-display text-[2.5rem] font-bold leading-[1.05] tracking-[-0.03em] [overflow-wrap:anywhere] lg:text-5xl xl:text-[4rem]">{t(`${screen}.headline`)}</p>
          <p className="text-base leading-relaxed text-tint lg:text-lg">{t(`${screen}.line`)}</p>
        </div>
        <nav aria-label={t("legalNav")} className="relative self-start max-lg:hidden">
          <Link href="/privacy" className="inline-flex min-h-11 items-center text-base text-surface hover:text-surface">
            {t("privacy")}
          </Link>
        </nav>
      </header>

      <main id="main-content" tabIndex={-1} aria-labelledby={TITLE_ID} className="flex flex-col items-center px-6 pb-6 pt-6 sm:px-10 lg:justify-center lg:px-12 lg:py-12">
        <div className="flex w-full max-w-[25rem] flex-col gap-5 lg:gap-6">
          <div className="flex justify-end">
            <LocaleSwitcher />
          </div>
          <h1 id={TITLE_ID} className="font-display text-3xl font-bold leading-none tracking-[-0.03em] lg:text-[2.5rem]">
            {title}
          </h1>
          {children}
          <p className="text-sm lg:hidden">
            <Link href="/privacy" className="inline-flex min-h-11 items-center">
              {t("privacy")}
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
