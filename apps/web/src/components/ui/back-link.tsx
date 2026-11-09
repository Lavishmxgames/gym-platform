import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";

/** The way back above the title of a detail page: an underlined link with a small arrow that points left, 44 px tall. Royal on stone 8.31 to 1 */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex min-h-11 min-w-11 items-center gap-1.5 self-start font-semibold text-royal">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="shrink-0">
        <path d="M10 3.5L5.5 8l4.5 4.5" />
      </svg>
      {children}
    </Link>
  );
}
