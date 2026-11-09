import { useTranslations } from "next-intl";
import { BlockError } from "@/components/ui/block-error";
import { Card } from "@/components/ui/card";
import { Section } from "@/components/ui/section";
import { TextLink } from "@/components/ui/text-link";
import { Link } from "@/i18n/navigation";
import { HISTORY_LIMIT } from "@/lib/history-data";
import { LineChart } from "./line-chart";
import type { Loaded, LoadsModel } from "./types";

/**
 * The heaviest set of each recent session, one small chart per exercise as small multiples. Each chart has its own scale, so two
 * exercises are never compared with each other, and says so. A card is the name (a link to the page of that exercise, with the
 * whole card as its target), the latest value and its date, the line and the last five sessions written out. The numbers come
 * from the performed sets only, never from the prescription. The word record and points are not used: a load is a number and a date.
 * The full list of exercises stays below, folded, so every exercise page is one link away.
 */
export function LoadsSection({ model, retryHref }: { model: Loaded<LoadsModel>; retryHref: string }) {
  const t = useTranslations("Progress.loads");
  const te = useTranslations("Progress");
  return (
    <Section id="loads" title={t("title")} subtitle={t("subtitle")}>
      {!model.ok ? (
        <Card level="secondary">
          <BlockError message={te("error")} retry={te("retry")} href={retryHref} />
        </Card>
      ) : model.value.all.length === 0 ? (
        <Card level="secondary" className="border-dashed">
          <div className="flex flex-col gap-1">
            <p className="font-display text-card font-semibold tracking-tight text-ink">{t("emptyTitle")}</p>
            <p className="text-sm text-gray">{t("emptyText")}</p>
          </div>
          <TextLink href="/app/programs" className="self-start">
            {t("emptyLink")}
          </TextLink>
        </Card>
      ) : (
        <>
          {model.value.items.length > 0 ? (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {model.value.items.map((item) => (
                <Card key={item.id} level="secondary" as="li" className="relative gap-3">
                  <h3 className="text-card font-semibold tracking-tight text-ink [overflow-wrap:anywhere]">
                    <Link href={`/app/progress/${item.id}`} className="inline-flex min-h-11 items-center text-ink no-underline after:absolute after:inset-0 after:rounded-3xl after:content-['']">
                      {item.name}
                    </Link>
                  </h3>
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-display text-title font-bold tracking-tight tabular-nums text-ink [overflow-wrap:anywhere]">{item.value}</span>
                    <span className="text-sm text-gray">{item.day}</span>
                  </p>
                  {item.geometry ? <LineChart geometry={item.geometry} box={item.box} label={t("chartLabel", { name: item.name })} className="h-16" /> : null}
                  <p className="text-sm text-gray">{item.summary}</p>
                </Card>
              ))}
            </ul>
          ) : null}
          {model.value.truncated ? <p className="text-sm text-gray">{te("truncated", { limit: HISTORY_LIMIT })}</p> : null}
          <details className="text-base">
            <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-royal underline">{t("all", { count: model.value.all.length })}</summary>
            <ul className="mt-1 flex flex-col">
              {model.value.all.map((row) => (
                <li key={row.id} className="border-t border-gray/25">
                  <Link href={`/app/progress/${row.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 no-underline">
                    <span className="font-semibold text-ink [overflow-wrap:anywhere]">{row.name}</span>
                    <span className="text-sm text-gray">{t("rowMeta", { count: row.sets, day: row.day })}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </Section>
  );
}
