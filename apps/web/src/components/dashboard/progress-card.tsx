import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { MiniLineChart } from "./mini-line-chart";
import type { ProgressModel } from "./types";

const panel = "flex flex-col gap-3 rounded-3xl border border-gray/25 bg-surface p-6 text-ink";

/**
 * Progress of the exercise trained most recently: the top set of its last sessions, from PERFORMED sets only. The chart
 * has an accessible name and the same values are written below it as a list, never only a picture.
 */
export function ProgressCard({ model }: { model: ProgressModel }) {
  const t = useTranslations("Dashboard.progress");
  const locale = useLocale();
  if (model === null) {
    return (
      <section aria-labelledby="progress-title" className={panel}>
        <h2 id="progress-title" className="text-xl font-bold tracking-tight">
          {t("title")}
        </h2>
        <p className="text-base text-gray">{t("empty")}</p>
        <Button href="/app/log" variant="secondary" className="self-start">
          {t("start")}
        </Button>
      </section>
    );
  }
  const count = model.values.length;
  const values = new Intl.ListFormat(locale, { type: "conjunction", style: "long" }).format(model.values.map((value) => value.text));
  return (
    <section aria-labelledby="progress-title" className={panel}>
      <h2 id="progress-title" className="text-xl font-bold tracking-tight">
        {t(model.metric === "load" ? "loadHeading" : "valueHeading", { exercise: model.name })}
      </h2>
      <MiniLineChart points={model.chart} integer={model.metric === "value"} label={t("chartLabel", { exercise: model.name, count, values })} />
      <p className="text-sm text-gray">{t("valuesText", { count, values })}</p>
      <ol className="flex flex-col gap-1 text-base">
        {model.values.map((value) => (
          <li key={value.day} className="flex justify-between gap-3">
            <span className="text-gray">{value.day}</span>
            <span className="font-semibold">{value.text}</span>
          </li>
        ))}
      </ol>
      <Link href={`/app/progress/${model.exerciseId}`} className="inline-flex min-h-11 items-center self-start text-base">
        {t("more")}
      </Link>
    </section>
  );
}
