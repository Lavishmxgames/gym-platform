import { Link } from "@/i18n/navigation";

export type SegmentedOption = { href: string; label: string; current: boolean };

/**
 * The sub navigation of a tab: two or three options that are links to pages (never tabs inside a tab, nothing is hidden on the same
 * page). It is a `nav` with the label from the caller and the current option marked with `aria-current="page"`, shown filled navy.
 * Only the options that exist are passed in, so a screen that is not built yet is not a dead link: the caller adds it when it ships.
 * Each option is 44 px tall. `compact` narrows the padding on a phone so four short options fit. Surface on navy 15.07 to 1, ink on surface 16.88 to 1.
 */
export function SegmentedControl({ label, options, compact = false }: { label: string; options: SegmentedOption[]; compact?: boolean }) {
  return (
    <nav aria-label={label} className="max-w-full self-start">
      <ul className="inline-flex max-w-full rounded-full border border-gray/25 bg-surface p-1">
        {options.map((option) => (
          <li key={option.href} className="flex min-w-0">
            <Link
              href={option.href}
              aria-current={option.current ? "page" : undefined}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-full ${compact ? "whitespace-nowrap px-2 text-sm sm:px-6 sm:text-base" : "px-6"} text-center font-semibold no-underline ${option.current ? "bg-navy text-surface hover:text-surface" : "text-ink"}`}>
              {option.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
