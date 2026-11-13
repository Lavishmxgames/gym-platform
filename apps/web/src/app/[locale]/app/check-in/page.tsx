import {
  bodyWeightRowSchema,
  CHECK_IN_MAX_DAYS_BACK,
  CHECK_IN_NOTES_MAX,
  checkInDayProblem,
  checkInRowSchema,
  dayInTimeZone,
  displayWeight,
  formatWeight,
  isCalendarDay,
  isValidTimeZone,
  profileRowSchema,
  shiftDay,
  sortDiscomforts,
  weightReminderDue,
  type CheckInRow,
} from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { CheckInForm } from "@/components/check-in-form";
import { RemoveCheckIn } from "@/components/remove-check-in";
import { CheckInWeek } from "@/components/check-in-week";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormMessage, helpClass, inputClass, labelClass } from "@/components/ui/field";
import { InfoIcon } from "@/components/ui/icons";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { Section } from "@/components/ui/section";
import { StatusChip } from "@/components/ui/status-chip";
import { WeeklyWeightForm } from "@/components/weekly-weight-form";
import { redirect } from "@/i18n/navigation";
import { traceBlock } from "@/lib/block-trace";
import { checkInWeek } from "@/lib/check-in-week";
import { formatDay, formatShortDay } from "@/lib/format";
import { requireConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";
import { parseRows } from "@/lib/workout-data";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string; day?: string }>;
};

// The whole window of days a person can fill in: today and the 14 before it
const RECENT_DAYS = CHECK_IN_MAX_DAYS_BACK + 1;

/**
 * Daily check-in of the signed in person: sleep, how hard the session felt and discomfort. It is health
 * data entered by the person and only they can read it, the database enforces that with row level security
 * and the queries name the own person as well. The screen gives no medical advice.
 */
export default async function CheckInPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { error, day: requestedDay } = await searchParams;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);

  // The profile first: a person who hides their weight (ADR 0017) gets no weight query, no reminder and no last weight
  const profileResult = await supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone, hide_weight").eq("id", auth.user.id).maybeSingle();
  // A failed profile query is an outage, and no weight is read before it is known whether the person hides it
  if (profileResult.error) throw new Error("check-in unavailable");
  const profile = profileRowSchema.safeParse(profileResult.data);
  // Fails closed: a profile that cannot be read as a profile never shows or asks for the weight
  const hideWeight = !profile.success || profile.data.hide_weight;
  const [checkInsResult, weightResult] = await Promise.all([
    supabase
      .from("daily_check_ins")
      .select("id, checked_on, sleep_hours, sleep_quality, session_effort, digestive_tolerance, notes, check_in_discomforts(zone, intensity)")
      .eq("user_id", auth.user.id)
      .order("checked_on", { ascending: false })
      .limit(RECENT_DAYS),
    // The latest weight in kg, for the weekly reminder
    hideWeight
      ? Promise.resolve({ data: [], error: null })
      : supabase
          .from("body_metrics")
          .select("id, measured_on, weight_kg")
          .eq("user_id", auth.user.id)
          .not("weight_kg", "is", null)
          .order("measured_on", { ascending: false })
          .limit(1),
  ]);
  // A failed check-in query is an outage: an empty list would invite the person to enter the day again, and the form would
  // open empty over an answer that exists. The weight is its own block (ADR 0014): if only it fails, the rest of the page
  // works, the block says so, and no reminder and no last weight are shown
  if (checkInsResult.error) throw new Error("check-in unavailable");
  const weightFailed = Boolean(weightResult.error);
  if (weightResult.error) traceBlock("check-in-weight", weightResult.error);

  const checkIns = parseRows(checkInRowSchema, checkInsResult.data);
  // Without a usable time zone UTC decides which day is today, and the screen says so
  const timeZoneFallback = !(profile.success && isValidTimeZone(profile.data.timezone));
  const zone = profile.success && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC";
  const today = dayInTimeZone(zone);
  // The day to fill in comes from the address (a plain GET form, it works without JavaScript) and holds no health data.
  // Anything outside the window of today and the 14 days before falls back to today and says so
  const dayOutOfWindow = requestedDay !== undefined && (!isCalendarDay(requestedDay) || checkInDayProblem(requestedDay, today) !== null);
  const chosen = requestedDay !== undefined && !dayOutOfWindow ? requestedDay : today;
  const chosenCheckIn = checkIns.find((item) => item.checked_on === chosen) ?? null;
  const latestWeight = weightFailed ? null : (parseRows(bodyWeightRowSchema, weightResult.data)[0] ?? null);
  const weightUnit = profile.success ? profile.data.weight_unit : "kg";
  const t = await getTranslations("CheckIn");

  function summary(item: CheckInRow): string[] {
    const parts: string[] = [];
    if (item.sleep_hours !== null) parts.push(t("summary.sleepHours", { hours: item.sleep_hours }));
    if (item.sleep_quality !== null) parts.push(t("summary.sleepQuality", { quality: t(`quality.${item.sleep_quality}`) }));
    if (item.session_effort !== null) parts.push(t("summary.sessionEffort", { effort: item.session_effort }));
    if (item.digestive_tolerance !== null) parts.push(t("summary.digestive", { feeling: t(`digestive.${item.digestive_tolerance}`) }));
    return parts;
  }

  const week = checkInWeek(
    today,
    checkIns.map((item) => item.checked_on),
    locale,
  );
  // The state of the day on screen: a check-in exists, it is today and still open, or it is a day gone by without one
  const chip = chosenCheckIn ? { state: "done" as const, label: t("status.done") } : chosen === today ? { state: "pending" as const, label: t("status.pending") } : { state: "missed" as const, label: t("status.missed") };

  return (
    <Page>
      <PageHeader title={t("title")} badge={<StatusChip state={chip.state}>{chip.label}</StatusChip>} intro={t("intro")} />

      {error === "delete_failed" ? (
        <FormMessage tone="error" size="base" role="alert">
          {t("errors.delete_failed")}
        </FormMessage>
      ) : null}

      {/* On a phone and a tablet the order is the safety notice (as in the old page, right after the header), the day picker, the form,
          the weight and the week. From 1280 px the notice, the picker and the week are a column on the right that stays in view
          while the form scrolls, and the form and the weight are on the left. The right column is `contents` below 1280 px, so its
          blocks take part in the order of the page, and a real sticky box from there */}
      <div className="flex flex-col gap-7 sm:gap-8 lg:gap-10 xl:grid xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
        <div className="contents xl:sticky xl:top-6 xl:col-start-2 xl:row-start-1 xl:flex xl:min-w-0 xl:flex-col xl:gap-10">
          {/* The safety notice stays prominent and calm: a tint card with an icon and the fixed text. It has no symptom list and no triage */}
          <Panel tone="tint" as="aside" aria-labelledby="check-in-notice" className="order-1 xl:order-3">
            <div className="flex items-start gap-4">
              <InfoIcon className="mt-0.5 size-6 text-royal" />
              <div className="flex flex-col gap-1">
                <h2 id="check-in-notice" className="text-lg font-bold tracking-tight text-navy">
                  {t("noticeTitle")}
                </h2>
                <p className="text-base">{t("notice")}</p>
              </div>
            </div>
          </Panel>

          {/* A compact control near the top, before the long form, so a keyboard user reaches it first. It opens by itself when the day was refused */}
          <details open={dayOutOfWindow} className="order-2 rounded-3xl border border-gray/25 bg-surface text-ink xl:order-2">
            <summary className="flex min-h-11 cursor-pointer items-center px-5 py-2 text-base font-semibold text-royal">{t("dayPickerOpen")}</summary>
            <form method="get" className="flex flex-col gap-4 px-5 pb-5">
              <div className="flex flex-col gap-2">
                <label htmlFor="day" className={labelClass}>
                  {t("dayPicker")}
                </label>
                <input
                  id="day"
                  name="day"
                  type="date"
                  autoComplete="off"
                  required
                  min={shiftDay(today, -CHECK_IN_MAX_DAYS_BACK)}
                  max={today}
                  defaultValue={chosen}
                  aria-describedby={dayOutOfWindow ? "day-help day-error" : "day-help"}
                  aria-invalid={dayOutOfWindow ? true : undefined}
                  className={inputClass}
                />
                <p id="day-help" className={helpClass}>
                  {t("dayPickerHelp", { days: CHECK_IN_MAX_DAYS_BACK })}
                </p>
                {dayOutOfWindow ? (
                  <FormMessage tone="error" id="day-error" role="alert">
                    {t("dayOutOfWindow", { days: CHECK_IN_MAX_DAYS_BACK })}
                  </FormMessage>
                ) : null}
              </div>
              <Button type="submit" variant="secondary" className="self-start">
                {t("dayPickerShow")}
              </Button>
            </form>
          </details>

          <div className="order-4 xl:order-1">
            <CheckInWeek days={week} chosen={chosen} />
          </div>
        </div>

        <div className="order-3 flex min-w-0 flex-col gap-7 sm:gap-8 lg:gap-10 xl:order-none xl:col-start-1 xl:row-start-1">
          <CheckInForm
            key={chosen}
            defaults={
              chosenCheckIn
                ? {
                    sleepHours: chosenCheckIn.sleep_hours,
                    sleepQuality: chosenCheckIn.sleep_quality,
                    sessionEffort: chosenCheckIn.session_effort,
                    digestiveTolerance: chosenCheckIn.digestive_tolerance,
                    notes: chosenCheckIn.notes,
                    discomforts: sortDiscomforts(chosenCheckIn.check_in_discomforts),
                  }
                : null
            }
            notesMax={CHECK_IN_NOTES_MAX}
            checkedOn={chosen}
            dayLabel={formatDay(chosen, locale)}
            isToday={chosen === today}
            timeZone={zone}
            timeZoneFallback={timeZoneFallback}
          />

          <WeeklyWeightForm
            unit={weightUnit}
            optional={hideWeight}
            reminderDue={!hideWeight && !weightFailed && weightReminderDue(latestWeight?.measured_on ?? null, today)}
            lastWeight={
              latestWeight
                ? { text: formatWeight(displayWeight(latestWeight.weight_kg, weightUnit), weightUnit), day: formatShortDay(latestWeight.measured_on, locale) }
                : null
            }
            {...(weightFailed && !hideWeight ? { readFailed: { href: chosen === today ? "/app/check-in" : `/app/check-in?day=${chosen}` } } : {})}
          />
        </div>
      </div>

      <Section id="recent" title={t("recentTitle")}>
        {checkIns.length === 0 ? (
          <Card level="secondary">
            <p className="text-base text-gray">{t("empty")}</p>
          </Card>
        ) : (
          <Card level="quiet">
            <ul className="flex flex-col">
              {checkIns.map((item) => (
                <li key={item.id} className="flex flex-col gap-1 border-b border-gray/25 px-1 py-4 text-base">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="font-semibold text-ink">
                      {formatDay(item.checked_on, locale)}
                      {item.checked_on === today ? ` · ${t("today")}` : ""}
                    </p>
                    <RemoveCheckIn checkInId={item.id} dayLabel={formatDay(item.checked_on, locale)} />
                  </div>
                  {summary(item).length > 0 ? <p>{summary(item).join(" · ")}</p> : null}
                  {item.check_in_discomforts.length > 0 ? (
                    <p>
                      {sortDiscomforts(item.check_in_discomforts)
                        .map((discomfort) => t("summary.discomfort", { zone: t(`zones.${discomfort.zone}`), intensity: discomfort.intensity }))
                        .join(" · ")}
                    </p>
                  ) : null}
                  {item.notes ? <p className="whitespace-pre-wrap">{item.notes}</p> : null}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </Section>

      <Button href="/app" variant="secondary" className="self-start">
        {t("back")}
      </Button>
    </Page>
  );
}

