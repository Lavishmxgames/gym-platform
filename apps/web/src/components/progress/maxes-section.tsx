import { useTranslations } from "next-intl";
import { BlockError } from "@/components/ui/block-error";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Section } from "@/components/ui/section";
import type { Loaded, MaxItem } from "./types";

/**
 * The latest one rep max of up to three exercises, in the unit of the person, with the link to the maxes screen. A quiet
 * list: hairlines, no box. The page picks and formats them. Progress reads, so the only button is an outline one.
 */
export function MaxesSection({ model }: { model: Loaded<MaxItem[]> }) {
  const t = useTranslations("Progress");
  const items = model.ok ? model.value : [];
  return (
    <Section id="maxes" title={t("maxes.title")} link={model.ok && items.length > 0 ? { href: "/app/maxes", label: t("maxes.all") } : undefined}>
      {!model.ok ? (
        <Card level="secondary">
          <BlockError message={t("error")} retry={t("retry")} href="/app/progress" />
        </Card>
      ) : items.length === 0 ? (
        <Card level="secondary">
          <p className="text-base text-gray">{t("maxes.empty")}</p>
          <Button href="/app/maxes" variant="secondary" className="self-start">
            {t("maxes.add")}
          </Button>
        </Card>
      ) : (
        <Card level="quiet" as="ul">
          {items.map((item) => (
            <li key={item.id} className="flex min-h-18 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-gray/25 px-1 py-3">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-row font-semibold text-ink [overflow-wrap:anywhere]">{item.name}</span>
                <span className="text-sm text-gray">{t("maxes.measuredOn", { day: item.day })}</span>
              </span>
              <span className="font-display text-figure font-bold tracking-tight tabular-nums text-ink">{item.weight}</span>
            </li>
          ))}
        </Card>
      )}
    </Section>
  );
}
