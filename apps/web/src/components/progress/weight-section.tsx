import { useTranslations } from "next-intl";
import { BlockError } from "@/components/ui/block-error";
import { Card } from "@/components/ui/card";
import { Section } from "@/components/ui/section";
import { TextLink } from "@/components/ui/text-link";
import type { Loaded, WeightModel } from "./types";
import { WeightSparkline } from "./weight-sparkline";

/**
 * The weight in Progress: the latest value with its date and the neutral chart of the last 90 days, with the same values
 * as a table. Weight rules (ADR 0014, 0017): value and date, no arrows, no change since the last one, no goal, no colour of
 * good or bad. The page does not even render this section for a person who hides their weight, and does not read it.
 * Secondary card: Progress reads, it has no filled button.
 */
export function WeightSection({ model }: { model: Loaded<WeightModel | null> }) {
  const t = useTranslations("Progress");
  return (
    <Section id="weight" title={t("weight.title")} subtitle={t("weight.subtitle")}>
      <Card level="secondary">{model.ok ? <Content weight={model.value} /> : <BlockError message={t("error")} retry={t("retry")} href="/app/progress" />}</Card>
    </Section>
  );
}

function Content({ weight }: { weight: WeightModel | null }) {
  const t = useTranslations("Progress.weight");
  if (weight === null) {
    return (
      <>
        <div className="flex flex-col gap-1">
          <p className="font-display text-section font-semibold tracking-tight text-ink">{t("emptyTitle")}</p>
          <p className="text-sm text-gray">{t("emptyText")}</p>
        </div>
        <TextLink href="/app/check-in" className="self-start">
          {t("add")}
        </TextLink>
      </>
    );
  }
  return (
    <>
      <dl className="flex flex-col gap-2">
        <dt className="text-sm font-semibold uppercase tracking-[0.06em] text-gray">{t("label")}</dt>
        <dd className="font-display text-title font-bold tracking-tight tabular-nums text-ink [overflow-wrap:anywhere]">{weight.value}</dd>
        <dd className="text-sm text-gray">{weight.ago === null ? t("dateOnly", { day: weight.day }) : t("date", { day: weight.day, days: weight.ago })}</dd>
      </dl>
      {weight.trend ? <WeightSparkline trend={weight.trend} /> : null}
      <TextLink href="/app/check-in" className="self-start">
        {t("update")}
      </TextLink>
    </>
  );
}
