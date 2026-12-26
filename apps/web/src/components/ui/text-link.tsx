import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";

export type TextLinkTone = "light" | "dark";

// 44 px target. The underline comes from the base style of `a`, colour is never the only sign of a link
const base = "inline-flex min-h-11 min-w-11 items-center gap-1.5 font-semibold";

const tones: Record<TextLinkTone, string> = {
  // Royal on stone 8.31 to 1, on surface 9.71. The hover colour of the base style is ink
  light: "text-royal",
  // Surface on navy 15.07 to 1, so it stays readable on hover too
  dark: "text-surface hover:text-tint",
};

/**
 * The same look for a control that is not a link. 44 px target, 14 px, underlined, never colour alone.
 * `textButtonClass` is a destructive text button inside a form (danger on surface 8.6 to 1, on tint above 4.5 to 1)
 * `summaryLinkClass` is the trigger of a native `details` (royal on surface 9.71 to 1) and `summaryButtonClass` is such a trigger with the look
 * of the outlined button (royal on stone 8.31 to 1). Each one is a whole literal so the scan tests can read it.
 */
export const textButtonClass = "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center px-2 text-sm font-semibold text-danger underline underline-offset-4 hover:text-ink";
/** The text button as the trigger of a `details`: no disclosure triangle in Safari or older WebKit */
export const summaryTextButtonClass = "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center px-2 text-sm font-semibold text-danger underline underline-offset-4 hover:text-ink list-none [&::-webkit-details-marker]:hidden";
export const summaryLinkClass = "inline-flex min-h-11 cursor-pointer items-center font-semibold text-royal underline underline-offset-4 hover:text-ink";
export const summaryButtonClass = "flex min-h-12 cursor-pointer list-none items-center justify-center rounded-full border-2 border-royal px-6 py-2 text-center font-semibold text-royal hover:bg-royal hover:text-surface [&::-webkit-details-marker]:hidden";

/** A link written as underlined text with a small arrow: the way of every secondary action of the page anatomy */
export function TextLink({ href, tone = "light", className = "", children }: { href: string; tone?: TextLinkTone; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={`${base} ${tones[tone]} ${className}`}>
      {children}
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="shrink-0">
        <path d="M6 3.5L10.5 8 6 12.5" />
      </svg>
    </Link>
  );
}
