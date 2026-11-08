import type { ReactNode } from "react";

/**
 * The top of every private page: a small eyebrow, the one h1 in Space Grotesk (the base style sets the family) and a short
 * intro in gray 16 px. It is a plain block, not a `header`, so the page keeps the single banner of the shell. The texts come
 * from the caller so they go through i18n. Royal on stone 8.31 to 1, gray on stone 6.97 to 1.
 */
export function PageHeader({ eyebrow, title, intro }: { eyebrow?: ReactNode; title: ReactNode; intro?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {eyebrow ? <p className="text-sm font-semibold uppercase tracking-[0.14em] text-royal">{eyebrow}</p> : null}
      <h1 className="text-3xl font-bold leading-tight tracking-tight text-ink sm:text-4xl">{title}</h1>
      {intro ? <p className="max-w-2xl text-base leading-relaxed text-gray">{intro}</p> : null}
    </div>
  );
}
