import type { ReactNode } from "react";

/**
 * The top of every private page: the one h1 in Space Grotesk (the base style sets the family), one line of context in gray
 * 16 px and, optionally, one action. The action sits to the right from 640 px and takes the full width below it. A page that
 * only reads has no action. A small eyebrow is still accepted by the screens that were built before the page anatomy.
 * It is a plain block, not a `header`, so the page keeps the single banner of the shell. The texts come from the caller so
 * they go through i18n. Title 30/34, 36/40 from 640 px, 40/44 from 1024 px. Royal on stone 8.31 to 1, gray on stone 6.97 to 1.
 */
export function PageHeader({ eyebrow, title, intro, action, badge }: { eyebrow?: ReactNode; title: ReactNode; intro?: ReactNode; action?: ReactNode; badge?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
      <div className="flex min-w-0 flex-col gap-2">
        {eyebrow ? <p className="text-sm font-semibold uppercase tracking-[0.14em] text-royal">{eyebrow}</p> : null}
        {badge ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className="text-title font-bold tracking-tight text-ink sm:text-title-md lg:text-title-lg">{title}</h1>
            {badge}
          </div>
        ) : (
          <h1 className="text-title font-bold tracking-tight text-ink sm:text-title-md lg:text-title-lg">{title}</h1>
        )}
        {intro ? <p className="max-w-prose text-base text-gray">{intro}</p> : null}
      </div>
      {action ? <div className="flex flex-col sm:shrink-0 sm:flex-row [&>*]:w-full sm:[&>*]:w-auto">{action}</div> : null}
    </div>
  );
}
