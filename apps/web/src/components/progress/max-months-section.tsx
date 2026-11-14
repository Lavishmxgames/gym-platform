import { useTranslations } from "next-intl";
import { BlockError } from "@/components/ui/block-error";
import { Card } from "@/components/ui/card";
import { Section } from "@/components/ui/section";
import { LineChart } from "./line-chart";
import type { Loaded, MaxMonthsModel } from "./types";

/**
 * The maxes of each exercise by month: the current max with its date and type (tested or estimated) as text, a small line over the
 * last 12 months and the same values written out under it. Each chart has its own scale and says so. Corrections are respected
 * by the page (a replaced entry never shows). No points, no medals and no comparison: a max is a number, a date and how it was
 * entered. Progress reads, so there is no button. With no maxes at all the section is not drawn, the Maxes block above already
 * explains how to log the first one.
 */
export function MaxMonthsSection({ model, retryHref }: { model: Loaded<MaxMonthsModel>; retryHref: string }) {
  const t = useTranslations("Progress.maxMonths");
  const te = useTranslations("Progress");
  if (model.ok && model.value.items.length === 0) return null;
  return (
    <Section id="max-months" title={t("title")} subtitle={t("subtitle")} link={model.ok ? { href: "/app/maxes", label: te("maxes.all") } : undefined}>
      {!model.ok ? (
        <Card level="secondary">
          <BlockError message={te("error")} retry={te("retry")} href={retryHref} />
        </Card>
      ) : (
        <>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {model.value.items.map((item) => (
              <Card key={item.id} level="secondary" as="li" className="gap-3">
                <h3 className="text-card font-semibold tracking-tight text-ink [overflow-wrap:anywhere]">{item.name}</h3>
                <dl className="flex flex-col gap-0.5">
                  <dt className="text-sm font-semibold text-gray">{t("current")}</dt>
                  <dd className="font-display text-title font-bold tracking-tight tabular-nums text-ink [overflow-wrap:anywhere]">{item.value}</dd>
                  <dd className="text-sm text-gray">{item.meta}</dd>
                </dl>
                {item.geometry ? <LineChart geometry={item.geometry} box={item.box} label={item.chartLabel} className="h-16" /> : null}
                <p className="text-sm text-gray">{item.summary}</p>
              </Card>
            ))}
          </ul>
          {model.value.more ? <p className="text-sm text-gray">{t("limited", { count: model.value.shown })}</p> : null}
          {model.value.truncated ? <p className="text-sm text-gray">{t("truncated", { limit: model.value.limit })}</p> : null}
        </>
      )}
    </Section>
  );
}
