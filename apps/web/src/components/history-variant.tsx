import {
  chartSeries,
  displayWeight,
  formatDuration,
  formatWeight,
  loadInUnit,
  paceSecondsPerKm,
  seriesStats,
  setE1rmKg,
  takesNoLoad, usesExternalLoad,
  type ExerciseLoadSource,
  type HistorySet,
  type SeriesId,
  type Variant,
  type WeightUnit,
} from "@gym/shared";
import { useTranslations } from "next-intl";
import { ProgressChart } from "@/components/progress-chart";
import { formatShortDay } from "@/lib/format";

/** Rows of the list of every set. The sessions table above always has the whole history. */
export const MAX_SET_ROWS = 200;

type Props = { variant: Variant; /** How the exercise is loaded, as the library says */ exercise: ExerciseLoadSource; unit: WeightUnit; locale: string; index: number };

/**
 * The history of one way of reading an exercise (repetitions with the total load, seconds per side, and so on):
 * records, charts, a table by day and the list of sets. It shows only what was performed. Every chart has its
 * numbers in a table, so nothing depends on seeing the picture.
 */
export function HistoryVariant({ variant, exercise, unit, locale, index }: Props) {
  const t = useTranslations("Progress");
  const prefix = `variant-${index}`;
  const hasE1rm = variant.sessions.some((s) => s.e1rmKg !== null);
  const hasVolume = variant.sessions.some((s) => s.volumeKg !== null);

  const heading = [
    t(`measures.${variant.measure}`),
    variant.perSide ? t("perSide") : null,
    variant.loadRule === "total" ? null : t(`loadRules.${variant.loadRule}`),
  ]
    .filter((part) => part !== null)
    .join(" · ");

  /** Value of a chart in words: weights in the unit of the person, the rest in the measure of the sets */
  function seriesValue(id: SeriesId, value: number): string {
    return id === "bestValue" ? t(`measureValue.${variant.measure}`, { value }) : id === "volume" ? t("volumeValue", { value: formatWeight(value, unit) }) : formatWeight(value, unit);
  }

  const plain = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  /** Short text for the axis and the last point: "12,000 kg" and nothing more. The longer wording stays in the summary. */
  function shortValue(id: SeriesId, value: number): string {
    return id === "bestValue" ? t(`measureValue.${variant.measure}`, { value: plain.format(value) }) : `${plain.format(value)} ${unit}`;
  }

  const signed = new Intl.NumberFormat(locale, { signDisplay: "exceptZero", maximumFractionDigits: 1 });

  // A set without load on an externally loaded exercise (issue 315), a bike or a rope (issue 338) is not a bodyweight set
  const notBodyweight = usesExternalLoad(exercise, variant.loadRule) || takesNoLoad(exercise, variant.loadRule);

  /** `5000 m · 29:05 · 5:49 /km` for a distance with its time, `100 kg × 5`, `45 s`, `bodyweight × 12` or `12 reps`. The value typed in the same unit is shown untouched. */
  function setText(set: HistorySet): string {
    const amount = set.reps === null ? "" : t(`measureValue.${set.measure}`, { value: set.reps });
    const pace = paceSecondsPerKm(set);
    const value = pace === null ? amount : `${amount} · ${formatDuration(set.durationSeconds!)} · ${t("pace", { time: formatDuration(pace) })}`;
    if (set.loadKg === null) {
      if (set.measure !== "reps") return value;
      return notBodyweight && set.reps !== null ? t("repsOnly", { value: set.reps }) : t("bodyweightReps", { value });
    }
    const entered = set.enteredValue !== null && set.enteredUnit !== null ? { value: set.enteredValue, unit: set.enteredUnit } : undefined;
    return `${formatWeight(displayWeight(set.loadKg, unit, entered), unit)} × ${value}`;
  }

  const e1rmText = (kg: number | null) => (kg === null ? "" : formatWeight(loadInUnit(kg, unit), unit));
  const series = chartSeries(variant, unit);
  const sessionsNewestFirst = [...variant.sessions].reverse();
  const setsNewestFirst = [...variant.sets].reverse();
  const shownSets = setsNewestFirst.slice(0, MAX_SET_ROWS);
  const { records } = variant;

  return (
    <section aria-labelledby={`${prefix}-title`} className="flex flex-col gap-5">
      <h2 id={`${prefix}-title`} className="text-lg font-medium">
        {heading}
      </h2>
      {variant.loadRule === "unknown" ? <p className="text-xs text-neutral-700">{t("unknownRuleNote")}</p> : null}

      <div>
        <h3 className="text-sm font-medium">{t("records")}</h3>
        <dl className="mt-1 flex flex-col gap-2 text-sm">
          <div>
            <dt className="text-xs text-neutral-700">{variant.measure === "reps" ? t("recordHeaviest") : t("recordBest")}</dt>
            <dd>
              {setText(records.topSet.set)} · {formatShortDay(records.topSet.day, locale)}
            </dd>
          </div>
          {records.bestE1rm ? (
            <div>
              <dt className="text-xs text-neutral-700">{t("recordE1rm")}</dt>
              <dd>
                {e1rmText(records.bestE1rm.kg)} ({setText(records.bestE1rm.set)}) · {formatShortDay(records.bestE1rm.day, locale)}
              </dd>
            </div>
          ) : null}
          {records.bestVolume ? (
            <div>
              <dt className="text-xs text-neutral-700">{t("recordVolume")}</dt>
              <dd>
                {t("volumeValue", { value: formatWeight(loadInUnit(records.bestVolume.kg, unit), unit) })} · {formatShortDay(records.bestVolume.day, locale)}
              </dd>
            </div>
          ) : null}
        </dl>
      </div>

      {series.map((item) => {
        const stats = seriesStats(item.points);
        if (!stats) return null;
        const id = item.id;
        const summary =
          stats.count === 1
            ? t("summaryOne", { value: seriesValue(item.id, stats.last.value), day: formatShortDay(stats.last.day, locale) })
            : t("summary", {
                count: stats.count,
                first: seriesValue(item.id, stats.first.value),
                firstDay: formatShortDay(stats.first.day, locale),
                last: seriesValue(item.id, stats.last.value),
                lastDay: formatShortDay(stats.last.day, locale),
                change: id === "bestValue" ? t(`measureValue.${variant.measure}`, { value: signed.format(stats.change) }) : `${signed.format(stats.change)} ${unit}`,
                min: seriesValue(item.id, stats.min.value),
                max: seriesValue(item.id, stats.max.value),
              });
        return (
          <ProgressChart
            key={item.id}
            id={`${prefix}-${item.id}`}
            title={t(`series.${item.id}`, { unit: item.id === "bestValue" ? t(`measures.${variant.measure}`) : unit })}
            summary={summary}
            points={item.points}
            locale={locale}
            formatValue={(value) => shortValue(item.id, value)}
            integerAxis={item.id === "bestValue"}
          />
        );
      })}

      <div>
        <h3 id={`${prefix}-sessions`} className="text-sm font-medium">
          {t("sessionsTitle")}
        </h3>
        <div role="region" aria-labelledby={`${prefix}-sessions`} tabIndex={0} className="mt-1 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-500">
                <th scope="col" className="py-1 pr-3 font-medium">{t("columns.date")}</th>
                <th scope="col" className="py-1 pr-3 font-medium">{t("columns.sets")}</th>
                <th scope="col" className="py-1 pr-3 font-medium">{t("columns.bestSet")}</th>
                {hasE1rm ? <th scope="col" className="py-1 pr-3 font-medium">{t("columns.e1rm")}</th> : null}
                {hasVolume ? <th scope="col" className="py-1 font-medium">{t("columns.volume")}</th> : null}
              </tr>
            </thead>
            <tbody>
              {sessionsNewestFirst.map((session) => (
                <tr key={session.day} className="border-b border-neutral-200">
                  <th scope="row" className="py-1 pr-3 font-normal">{formatShortDay(session.day, locale)}</th>
                  <td className="py-1 pr-3">{session.setCount}</td>
                  <td className="py-1 pr-3">{setText(session.topSet)}</td>
                  {hasE1rm ? <td className="py-1 pr-3">{e1rmText(session.e1rmKg)}</td> : null}
                  {hasVolume ? <td className="py-1">{session.volumeKg === null ? "" : formatWeight(loadInUnit(session.volumeKg, unit), unit)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {hasE1rm ? <p className="mt-1 text-xs text-neutral-700">{t("e1rmNote")}</p> : null}
        {hasVolume ? <p className="text-xs text-neutral-700">{t("volumeNote")}</p> : null}
      </div>

      <details>
        <summary className="min-h-11 cursor-pointer py-2 text-sm underline">{t("allSets", { count: variant.setCount })}</summary>
        <div role="region" aria-label={t("allSetsRegion")} tabIndex={0} className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-500">
                <th scope="col" className="py-1 pr-3 font-medium">{t("columns.date")}</th>
                <th scope="col" className="py-1 pr-3 font-medium">{t("columns.set")}</th>
                <th scope="col" className="py-1 pr-3 font-medium">{t("columns.performed")}</th>
                <th scope="col" className="py-1 pr-3 font-medium">{t("columns.rpe")}</th>
                {hasE1rm ? <th scope="col" className="py-1 font-medium">{t("columns.e1rm")}</th> : null}
              </tr>
            </thead>
            <tbody>
              {shownSets.map((set) => (
                <tr key={set.id} className="border-b border-neutral-200">
                  <th scope="row" className="py-1 pr-3 font-normal">{formatShortDay(set.day, locale)}</th>
                  <td className="py-1 pr-3">{set.setNumber}</td>
                  <td className="py-1 pr-3">{setText(set)}</td>
                  <td className="py-1 pr-3">{set.rpe === null ? "" : set.rpe}</td>
                  {hasE1rm ? <td className="py-1">{e1rmText(setE1rmKg(set))}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {setsNewestFirst.length > shownSets.length ? <p className="text-xs text-neutral-700">{t("setsCapped", { shown: shownSets.length, total: setsNewestFirst.length })}</p> : null}
      </details>
    </section>
  );
}
