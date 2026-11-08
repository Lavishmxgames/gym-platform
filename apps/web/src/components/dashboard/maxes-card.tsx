import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { MaxItem } from "./types";

/** The latest one rep max of up to three exercises, in the unit of the person. The page picks and formats them. */
export function MaxesCard({ items }: { items: MaxItem[] }) {
  const t = useTranslations("Dashboard.maxes");
  return (
    <section aria-labelledby="maxes-title" className="flex flex-col gap-4 rounded-3xl border border-gray/25 bg-surface p-6 text-ink">
      <h2 id="maxes-title" className="text-xl font-bold tracking-tight">
        {t("title")}
      </h2>
      {items.length === 0 ? (
        <>
          <p className="text-base text-gray">{t("empty")}</p>
          <Button href="/app/maxes" variant="secondary" className="self-start">
            {t("add")}
          </Button>
        </>
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-gray/25 pb-3 last:border-b-0 last:pb-0">
                <span className="flex flex-col">
                  <span className="text-base">{item.name}</span>
                  <span className="text-sm text-gray">{t("measuredOn", { day: item.day })}</span>
                </span>
                <span className="font-display text-2xl font-bold">{item.weight}</span>
              </li>
            ))}
          </ul>
          <Link href="/app/maxes" className="inline-flex min-h-11 items-center self-start text-base">
            {t("all")}
          </Link>
        </>
      )}
    </section>
  );
}
