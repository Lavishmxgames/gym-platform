import { useTranslations } from "next-intl";
import { BlockError } from "@/components/ui/block-error";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Section } from "@/components/ui/section";
import { Link } from "@/i18n/navigation";
import type { Loaded, MaxItem } from "./types";

/**
 * The latest one rep max of up to three exercises, in the unit of the person, with the link to the maxes screen. A quiet
 * list: hairlines, no box, each row a link to the maxes screen. No points and no medals: a max is a number and its date. The page
 * picks and formats them. Progress reads, so the only button is an outline one.
 */
export function MaxesSection({ model, retryHref }: { model: Loaded<MaxItem[]>; retryHref: string }) {
  const t = useTranslations("Progress");
  const items = model.ok ? model.value : [];
  return (
    <Section id="maxes" title={t("maxes.title")} link={model.ok && items.length > 0 ? { href: "/app/maxes", label: t("maxes.all") } : undefined}>
      {!model.ok ? (
        <Card level="secondary">
          <BlockError message={t("error")} retry={t("retry")} href={retryHref} />
        </Card>
      ) : items.length === 0 ? (
        <Card level="secondary" className="border-dashed">
          <p className="text-base text-gray">{t("maxes.empty")}</p>
          <Button href="/app/maxes" variant="secondary" className="self-start">
            {t("maxes.add")}
          </Button>
        </Card>
      ) : (
        <Card level="quiet" as="ul">
          {items.map((item) => (
            <li key={item.id} className="border-b border-gray/25">
              <Link href="/app/maxes" className="flex min-h-18 items-center justify-between gap-x-3 px-1 py-3 no-underline">
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-row font-semibold text-ink [overflow-wrap:anywhere]">{item.name}</span>
                  <span className="text-sm text-gray">{t("maxes.measuredOn", { day: item.day })}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="font-display text-figure font-bold tracking-tight tabular-nums text-ink">{item.weight}</span>
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="shrink-0 text-royal">
                    <path d="M6 3.5L10.5 8 6 12.5" />
                  </svg>
                </span>
              </Link>
            </li>
          ))}
        </Card>
      )}
    </Section>
  );
}
