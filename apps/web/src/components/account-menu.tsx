"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, type FocusEvent } from "react";
import { signOutAction } from "@/app/actions/auth";
import { Link, usePathname } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import { isAccountPath } from "@/lib/app-nav";
import { attachDisclosure, focusLeft } from "@/lib/disclosure";
import { pathWithKeptQuery } from "@/lib/locale-query";
import { initialsOf, labelOf, type ShellPerson } from "@/lib/person-label";
import { NavIcon } from "./app-nav";
import { ChevronIcon } from "./ui/icons";

// Every row is 48 px tall, as in the board of proposal E (44 px is the floor of docs/accessibility.md). Ink on paper, navy on tint for the current row
const row = "flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-base font-medium text-ink no-underline hover:bg-tint hover:text-navy";
const rowCurrent = "flex min-h-12 w-full items-center gap-3 rounded-xl bg-tint px-3 text-base font-semibold text-navy no-underline";
// The two languages: the current one is filled navy and carries a check and aria-current, the other is plain navy text (never colour alone)
const languageCurrent = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full bg-navy px-3 text-sm font-semibold text-surface no-underline hover:text-surface";
const languageIdle = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-3 text-sm font-semibold text-navy no-underline hover:bg-tint";

const icon = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, focusable: false, className: "shrink-0" } as const;

/**
 * The account menu of the top bar, a disclosure (a button that shows a list of links) and not a `role="menu"`. It is a `details` with a
 * `summary`, so it opens and closes without JavaScript. The script only adds what the element does not do: Escape closes it and returns the
 * focus to the trigger, a tap outside closes it, so does the focus leaving it and so does going to another page.
 * Mi cuenta and Ajustes are links, the two languages are links to the same path in the other language, and Cerrar sesion is a form that posts
 * to the sign out action, never a link. It only navigates: every page still asks for the session and the database enforces access.
 */
export function AccountMenu({ person }: { person: ShellPerson | null }) {
  const t = useTranslations("AppShell");
  const locale = useLocale();
  const pathname = usePathname();
  // The language links keep the path and only the allowlisted flags of the query (reset=1, saved=1), never anything else
  const languageHref = pathWithKeptQuery(pathname, useSearchParams());
  const onAccount = isAccountPath(pathname);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const initials = initialsOf(person);
  const label = labelOf(person);
  const nameOnly = labelOf(person ? { name: person.name, email: null } : null);

  useEffect(() => {
    const details = detailsRef.current;
    const summary = summaryRef.current;
    if (!details || !summary) return;
    return attachDisclosure({ details, summary }, document);
  }, []);

  // A new page closes the panel, because the shell stays mounted between pages. This changes the DOM only, it holds no state
  useEffect(() => {
    if (detailsRef.current) detailsRef.current.open = false;
  }, [pathname]);

  function onBlur(event: FocusEvent<HTMLDetailsElement>) {
    if (detailsRef.current && focusLeft({ details: detailsRef.current }, event.relatedTarget)) detailsRef.current.open = false;
  }

  function close() {
    if (detailsRef.current) detailsRef.current.open = false;
  }

  return (
    <details ref={detailsRef} onBlur={onBlur} className="group relative">
      <summary
        ref={summaryRef}
        className={`flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-full pr-2 text-surface lg:pr-3 lg:text-ink [&::-webkit-details-marker]:hidden ${onAccount ? "bg-royal lg:bg-tint" : "max-lg:hover:bg-royal lg:hover:bg-tint lg:hover:text-ink"}`}>
        <span className="sr-only">{t("menu.button")}</span>
        <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sky text-sm font-bold text-ink lg:size-10 lg:bg-navy lg:text-surface">
          {initials ?? <NavIcon id="account" size={20} />}
        </span>
        {label ? <span className="max-w-40 truncate text-base font-semibold max-lg:sr-only">{label}</span> : null}
        <ChevronIcon />
      </summary>

      <div className="fixed inset-x-2 top-16 z-40 max-h-[calc(100vh-5rem)] overflow-y-auto rounded-2xl border border-gray/25 bg-paper p-2 text-ink shadow-lg [--focus-ring:var(--color-focus)] lg:absolute lg:inset-x-auto lg:top-full lg:right-0 lg:mt-2 lg:w-88">
        {label ? (
          <div className="flex min-w-0 flex-col gap-0.5 border-b border-gray/25 px-3 pt-2 pb-3">
            <span className="text-base font-semibold break-words text-ink">{label}</span>
            {nameOnly && person?.email ? <span className="text-sm break-all text-gray">{person.email}</span> : null}
          </div>
        ) : null}
        <ul className="flex flex-col gap-1 py-2">
          <li>
            <Link href="/app/account" aria-current={onAccount ? "page" : undefined} onClick={close} className={onAccount ? rowCurrent : row}>
              <NavIcon id="account" size={20} />
              <span className="flex-1">{t("nav.account")}</span>
              {onAccount ? <CurrentCheck /> : null}
            </Link>
          </li>
          <li>
            <Link href="/app/account#settings" onClick={close} className={row}>
              <SettingsIcon />
              {t("menu.settings")}
            </Link>
          </li>
          <li className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3">
            <span id="menu-language" className="flex items-center gap-3 text-base font-medium text-ink">
              <GlobeIcon />
              {t("menu.language")}
            </span>
            <span role="group" aria-labelledby="menu-language" className="inline-flex rounded-full border border-gray/25 bg-surface p-0.5">
              {routing.locales.map((value: Locale) => {
                const current = value === locale;
                return (
                  <Link key={value} href={languageHref} locale={value} hrefLang={value} lang={value} aria-current={current ? "true" : undefined} className={current ? languageCurrent : languageIdle}>
                    {current ? <TinyCheck /> : null}
                    {t(`menu.languages.${value}`)}
                  </Link>
                );
              })}
            </span>
          </li>
        </ul>
        <form action={signOutAction} className="border-t border-gray/25 pt-2">
          <button type="submit" className={`${row} text-left`}>
            <SignOutIcon />
            {t("menu.signOut")}
          </button>
        </form>
      </div>
    </details>
  );
}

function CurrentCheck() {
  return (
    <svg {...icon}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function TinyCheck() {
  return (
    <svg {...icon} width={14} height={14} strokeWidth={3}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg {...icon}>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6" />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg {...icon}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
    </svg>
  );
}

function SignOutIcon() {
  return (
    <svg {...icon}>
      <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9" />
    </svg>
  );
}
