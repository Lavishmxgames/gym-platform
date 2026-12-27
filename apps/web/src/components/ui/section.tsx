import type { ReactNode } from "react";
import { TextLink } from "./text-link";

/**
 * A block of a page: its title (an h2) sits on the background, not inside a card, with an optional line of help in gray 14 px
 * and an optional link on the right. The region is named by its title. `id` is required and unique in the page: it
 * names the heading (`{id}-title`) that the region points to, and the line of help is `{id}-subtitle` so a control can point to it. Title 22/28 in Space Grotesk, gap of 16 px to the content.
 */
export function Section({ id, title, subtitle, link, children }: { id: string; title: ReactNode; subtitle?: ReactNode | undefined; link?: { href: string; label: ReactNode } | undefined; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id={`${id}-title`} className="text-section font-semibold tracking-tight text-ink">
            {title}
          </h2>
          {subtitle ? <p id={`${id}-subtitle`} className="text-sm text-gray">{subtitle}</p> : null}
        </div>
        {link ? <TextLink href={link.href}>{link.label}</TextLink> : null}
      </div>
      {children}
    </section>
  );
}
