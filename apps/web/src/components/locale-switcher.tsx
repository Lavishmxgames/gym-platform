"use client";

import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Suspense } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { pathWithKeptQuery } from "@/lib/locale-query";

// The active language is filled and bold, so it does not depend on colour alone
const tones = {
  light: { group: "border-royal", active: "bg-royal text-surface hover:text-surface", other: "text-royal hover:bg-tint hover:text-navy" },
  dark: { group: "border-sky", active: "bg-surface text-navy hover:text-navy", other: "text-surface hover:bg-surface/15 hover:text-surface" },
} as const;

type Props = { onDark?: boolean };

/** Two links, one per language, so it works without JavaScript. Each one keeps the page and the allowed banners (issue 216) */
export function LocaleSwitcher(props: Props) {
  // useSearchParams needs a boundary on a page that is prerendered: until then the links carry the page alone
  return (
    <Suspense fallback={<Options {...props} search={null} />}>
      <OptionsWithQuery {...props} />
    </Suspense>
  );
}

function OptionsWithQuery(props: Props) {
  return <Options {...props} search={useSearchParams()} />;
}

function Options({ onDark = false, search }: Props & { search: { get(name: string): string | null } | null }) {
  const t = useTranslations("LocaleSwitcher");
  const locale = useLocale();
  const href = pathWithKeptQuery(usePathname(), search);
  const tone = onDark ? tones.dark : tones.light;

  return (
    <div role="group" aria-label={t("label")} className={`inline-flex gap-0.5 rounded-full border p-0.5 ${tone.group}`}>
      {routing.locales.map((value) => (
        <Link
          key={value}
          href={href}
          locale={value}
          replace
          lang={value}
          aria-current={value === locale ? "true" : undefined}
          // Choosing the current language does nothing: a reload would drop an error message or the next page of the second factor
          onClick={value === locale ? (event) => event.preventDefault() : undefined}
          className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-3.5 text-sm no-underline ${value === locale ? `font-bold forced-colors:underline ${tone.active}` : `font-semibold ${tone.other}`}`}
        >
          {/* The visible code is part of the name, so voice control finds "ES" (WCAG 2.5.3) */}
          <span>{value.toUpperCase()}</span>
          <span className="sr-only">, {t(value)}</span>
        </Link>
      ))}
    </div>
  );
}
