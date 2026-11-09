import { useTranslations } from "next-intl";
import { BlockError } from "@/components/ui/block-error";
import { Card } from "@/components/ui/card";
import { Section } from "@/components/ui/section";
import { TextLink } from "@/components/ui/text-link";
import type { Loaded, WeeksModel } from "./types";

/** Height in pixels of the tallest bar. The labels and the dates are outside it */
const BAR_MAX = 128;

/**
 * Finished workouts of the last eight weeks as bars: royal for a finished week, tint with a dashed outline for the week in
 * progress (the shape says it, not only the colour). Each bar has its number above it and its week below, as real text of 14 px.
 * The bars are small SVG shapes whose height is an attribute, so there is no style attribute, no client script and nothing that moves.
 * The scale always starts at zero. The whole chart is one image for assistive technology, named with the same numbers that
 * the text under it writes.
 */
export function WeeksSection({ model, retryHref }: { model: Loaded<WeeksModel | null>; retryHref: string }) {
  const t = useTranslations("Progress.weeks");
  const te = useTranslations("Progress");
  return (
    <Section id="weeks" title={t("title")}>
      {!model.ok ? (
        <Card level="secondary">
          <BlockError message={te("error")} retry={te("retry")} href={retryHref} />
        </Card>
      ) : model.value === null ? (
        <Card level="secondary" className="border-dashed">
          <div className="flex flex-col gap-1">
            <p className="font-display text-card font-semibold tracking-tight text-ink">{t("emptyTitle")}</p>
            <p className="text-sm text-gray">{t("emptyText")}</p>
          </div>
          <TextLink href="/app" className="self-start">
            {t("emptyLink")}
          </TextLink>
        </Card>
      ) : (
        <Card level="secondary">
          <div role="img" aria-label={model.value.summary} className="flex flex-col gap-2">
            <ol className="grid h-40 grid-cols-8 items-end gap-1 border-b border-gray/40" data-bars="">
              {model.value.weeks.map((week) => {
                const height = week.count === 0 ? 2 : Math.max(4, Math.round((week.count / model.value!.scale) * BAR_MAX));
                return (
                  <li key={week.label} className="flex min-w-0 flex-col items-stretch justify-end gap-1" data-count={week.count}>
                    <span className="text-center text-sm font-semibold tabular-nums text-ink">{week.count}</span>
                    <svg viewBox={`0 0 40 ${height}`} preserveAspectRatio="none" width="100%" height={height} aria-hidden="true" focusable="false" className="block rounded-t-md">
                      {week.current ? (
                        <rect x={1} y={1} width={38} height={Math.max(1, height - 1)} strokeWidth={2} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" className="fill-tint stroke-royal" />
                      ) : (
                        <rect x={0} y={0} width={40} height={height} className="fill-royal" />
                      )}
                    </svg>
                  </li>
                );
              })}
            </ol>
            <ol aria-hidden="true" className="grid grid-cols-8 gap-1 text-center text-sm text-gray">
              {model.value.weeks.map((week) => (
                <li key={week.label} className="min-w-0 [overflow-wrap:anywhere]">
                  {week.label}
                </li>
              ))}
            </ol>
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-gray">
            <li className="flex items-center gap-2">
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
                <rect width="14" height="14" rx="3" className="fill-royal" />
              </svg>
              {t("finished")}
            </li>
            <li className="flex items-center gap-2">
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
                <rect x="1" y="1" width="12" height="12" rx="3" strokeWidth="2" strokeDasharray="3 2" className="fill-tint stroke-royal" />
              </svg>
              {t("inProgress")}
            </li>
          </ul>
          <p className="text-sm text-gray">{model.value.summary}</p>
        </Card>
      )}
    </Section>
  );
}
