import { bodyWeightRowSchema, compareMaxesNewestFirst, currentMaxes, dayInTimeZone, daysBetween, displayWeight, formatWeight, isValidTimeZone, profileRowSchema, type WeightUnit } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { MaxesSection } from "@/components/progress/maxes-section";
import type { Loaded, MaxItem, WeightModel } from "@/components/progress/types";
import { WeightSection } from "@/components/progress/weight-section";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { Section } from "@/components/ui/section";
import { Link, redirect } from "@/i18n/navigation";
import { WEIGHT_SPARK_BOX, WEIGHT_TREND_LIMIT, weightSparkline, weightTrend, weightTrendRowSchema, weightTrendStart } from "@/lib/dashboard-data";
import { formatShortDay } from "@/lib/format";
import { HISTORY_LIMIT } from "@/lib/history-data";
import { traceBlock } from "@/lib/block-trace";
import { MAX_COLUMNS, MAX_WINDOW, correctionRows, maxRowSchema, maxWeightText, mergeMaxRows } from "@/lib/maxes-data";
import { createClient } from "@/lib/supabase/server";
import { exerciseName, exerciseRowSchema, parseRows } from "@/lib/workout-data";

type Props = { params: Promise<{ locale: string }> };

/** How many maxes the page lists, the maxes screen has all of them */
const MAXES_SHOWN = 3;

const listRowSchema = z.object({
  exercise_id: z.uuid(),
  workout_logs: z.object({ performed_on: z.string() }),
});

/**
 * Progress: the weight (value, date and the neutral 90 day chart, unless the person hides it), the latest maxes and the
 * exercises the signed in person has performed, newest first. Every query names the own person explicitly: a coach
 * with consent can read the workouts of a client through row level security, and those are not the personal history.
 * The weight and the maxes fail on their own (an error state in their block), the list of exercises still stops the page.
 * The rest of Progress is redesigned in issue 134.
 */
export default async function ProgressPage({ params }: Props) {
  const { locale } = await params;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  const userId = auth.user.id;

  // The preferences first: the choice to hide the weight decides whether the weights are read at all (ADR 0017).
  // Fails closed: a profile that cannot be read as a profile never shows the weight
  const profileResult = await supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone, hide_weight").eq("id", userId).maybeSingle();
  const profile = profileResult.error ? null : profileRowSchema.safeParse(profileResult.data);
  const unit: WeightUnit = profile?.success ? profile.data.weight_unit : "kg";
  const hideWeight = !profile?.success || profile.data.hide_weight;
  const zone = profile?.success && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC";
  const today = dayInTimeZone(zone);

  const [setsResult, exercisesResult, weightResult, trendResult, maxesResult, correctionsResult] = await Promise.all([
    supabase
      .from("set_logs")
      .select("exercise_id, workout_logs!inner(performed_on)")
      .eq("workout_logs.user_id", userId)
      .eq("completed", true)
      .order("created_at", { ascending: false })
      .limit(HISTORY_LIMIT),
    supabase.from("exercises").select("id, slug, category, default_bar_id, exercise_translations(locale, name)").order("slug").limit(1000),
    // The weights are not asked for when the person hides them: the latest one, and the last 90 days for the neutral chart
    // (newest first, so a limit never cuts the latest ones)
    hideWeight
      ? Promise.resolve({ data: [], error: null })
      : supabase.from("body_metrics").select("id, measured_on, weight_kg").eq("user_id", userId).not("weight_kg", "is", null).order("measured_on", { ascending: false }).order("id", { ascending: false }).limit(1),
    hideWeight
      ? Promise.resolve({ data: [], error: null })
      : supabase
          .from("body_metrics")
          .select("id, measured_on, weight_kg")
          .eq("user_id", userId)
          .not("weight_kg", "is", null)
          .gte("measured_on", weightTrendStart(today))
          .lte("measured_on", today)
          .order("measured_on", { ascending: false })
          .order("id", { ascending: false })
          .limit(WEIGHT_TREND_LIMIT),
    supabase.from("one_rep_maxes").select(MAX_COLUMNS).eq("user_id", userId).order("measured_on", { ascending: false }).order("created_at", { ascending: false }).limit(MAX_WINDOW),
    correctionRows(supabase, userId),
  ]);
  // A failed query is an outage, an empty list would tell the person their history is gone
  if (setsResult.error || exercisesResult.error) throw new Error("progress unavailable");

  const rows = parseRows(listRowSchema, setsResult.data);
  const exercises = parseRows(exerciseRowSchema, exercisesResult.data);
  const truncated = rows.length >= HISTORY_LIMIT;

  const summary = new Map<string, { sets: number; lastDay: string }>();
  for (const row of rows) {
    const held = summary.get(row.exercise_id);
    const day = row.workout_logs.performed_on;
    summary.set(row.exercise_id, { sets: (held?.sets ?? 0) + 1, lastDay: held && held.lastDay > day ? held.lastDay : day });
  }
  const items = exercises
    .flatMap((exercise) => {
      const found = summary.get(exercise.id);
      return found ? [{ id: exercise.id, name: exerciseName(exercise, locale), ...found }] : [];
    })
    .sort((a, b) => (a.lastDay < b.lastDay ? 1 : a.lastDay > b.lastDay ? -1 : a.name.localeCompare(b.name, locale)));

  const t = await getTranslations("Progress");

  // The trace keeps only the block and the error code, see lib/block-trace.ts
  for (const [block, error] of [
    ["profile", profileResult.error],
    ["weight", weightResult.error ?? trendResult.error],
    ["maxes", maxesResult.error ?? correctionsResult.error],
  ] as const) {
    if (error) traceBlock(block, error);
  }

  // The weight: a value and its date, and the neutral chart. No change, no goal, no colour. Null (not built at all) when hidden
  function buildWeight(): Loaded<WeightModel | null> {
    if (weightResult.error || trendResult.error) return { ok: false };
    const last = parseRows(bodyWeightRowSchema, weightResult.data)[0];
    if (!last) return { ok: true, value: null };
    const points = weightTrend(parseRows(weightTrendRowSchema, trendResult.data), today, unit);
    const spark = weightSparkline(points, today, unit, WEIGHT_SPARK_BOX);
    const values = points.map((point) => point.value);
    const ago = daysBetween(last.measured_on, today);
    return {
      ok: true,
      value: {
        value: formatWeight(displayWeight(last.weight_kg, unit), unit),
        day: formatShortDay(last.measured_on, locale),
        ago: ago >= 0 ? ago : null,
        trend: spark
          ? {
              count: points.length,
              low: formatWeight(Math.min(...values), unit),
              high: formatWeight(Math.max(...values), unit),
              path: spark.path,
              dots: spark.dots,
              rows: points.map((point) => ({ day: formatShortDay(point.day, locale), text: formatWeight(point.value, unit) })),
            }
          : null,
      },
    };
  }

  // The maxes: the latest of up to three exercises, in the unit of the person, as the dashboard listed them before
  function buildMaxes(): Loaded<MaxItem[]> {
    // Without the profile the unit is not known, so the block says it failed instead of showing a wrong unit
    if (maxesResult.error || correctionsResult.error || !profile?.success) return { ok: false };
    const newest = [...currentMaxes(mergeMaxRows(parseRows(maxRowSchema, maxesResult.data), parseRows(maxRowSchema, correctionsResult.data))).values()].sort(compareMaxesNewestFirst).slice(0, MAXES_SHOWN);
    return {
      ok: true,
      value: newest.map((max) => {
        const exercise = exercises.find((row) => row.id === max.exercise_id);
        return { id: max.id, name: exercise ? exerciseName(exercise, locale) : "", weight: maxWeightText(max, unit), day: formatShortDay(max.measured_on, locale) };
      }),
    };
  }

  return (
    <Page>
      <PageHeader title={t("title")} intro={t(hideWeight ? "pageIntroNoWeight" : "pageIntro")} />
      {hideWeight ? (
        // Hidden by a profile that cannot be read (fails closed), not by choice: say so, never with a value
        !profile?.success ? <p className="text-sm text-gray">{t("weightUnavailable")}</p> : null
      ) : (
        <WeightSection model={buildWeight()} />
      )}
      <MaxesSection model={buildMaxes()} />

      <Section id="exercises" title={t("exercises.title")} subtitle={t("intro")}>
        {truncated ? <p className="text-sm text-gray">{t("truncated", { limit: HISTORY_LIMIT })}</p> : null}

        {items.length === 0 ? (
          <p className="text-sm text-gray">{t("empty")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {items.map((item) => (
              <li key={item.id}>
                <Link href={`/app/progress/${item.id}`} className="flex min-h-11 items-center justify-between gap-3 rounded border border-gray/25 px-4 py-3">
                  <span>{item.name}</span>
                  <span className="text-right text-sm text-gray">
                    {t("setCount", { count: item.sets })} · {formatShortDay(item.lastDay, locale)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Link href="/app" className="inline-flex min-h-11 items-center self-start text-sm underline">
        {t("back")}
      </Link>
    </Page>
  );
}
