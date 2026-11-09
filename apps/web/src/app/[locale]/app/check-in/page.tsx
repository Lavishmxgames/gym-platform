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
import { Button } from "@/components/ui/button";
import { FormMessage, helpClass, inputClass, labelClass } from "@/components/ui/field";
import { InfoIcon } from "@/components/ui/icons";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, panelClass, panelTitleClass } from "@/components/ui/panel";
import { WeeklyWeightForm } from "@/components/weekly-weight-form";
import { redirect } from "@/i18n/navigation";
import { formatDay, formatShortDay } from "@/lib/format";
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
  // A failed query is an outage: an empty list would invite the person to enter the day again
  for (const result of [checkInsResult, weightResult]) {
    if (result.error) throw new Error("check-in unavailable");
  }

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
  const latestWeight = parseRows(bodyWeightRowSchema, weightResult.data)[0] ?? null;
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

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex max-w-3xl flex-col gap-6 p-4 sm:p-8 lg:py-10">
      <PageHeader eyebrow={t("eyebrow")} title={t("title")} intro={t("intro")} />

      {/* The safety notice stays prominent and calm: a tint card with an icon and the fixed text. It has no symptom list and no triage */}
      <Panel tone="tint" as="aside" aria-labelledby="check-in-notice">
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

      {error === "delete_failed" ? (
        <FormMessage tone="error" size="base" role="alert">
          {t("errors.delete_failed")}
        </FormMessage>
      ) : null}

      <form method="get" className={panelClass}>
        <div className="flex flex-col gap-2 sm:max-w-xs">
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
        reminderDue={!hideWeight && weightReminderDue(latestWeight?.measured_on ?? null, today)}
        lastWeight={
          latestWeight
            ? { text: formatWeight(displayWeight(latestWeight.weight_kg, weightUnit), weightUnit), day: formatShortDay(latestWeight.measured_on, locale) }
            : null
        }
      />

      <Panel>
        <h2 className={panelTitleClass}>{t("recentTitle")}</h2>
        {checkIns.length === 0 ? (
          <p className="text-base text-gray">{t("empty")}</p>
        ) : (
          <ul className="flex flex-col">
            {checkIns.map((item) => (
              <li key={item.id} className="flex flex-col gap-1 border-b border-gray/25 py-4 text-base first:pt-0 last:border-b-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="font-semibold">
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
                {item.notes ? <p className="whitespace-pre-wrap text-gray">{item.notes}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Button href="/app" variant="secondary" className="self-start">
        {t("back")}
      </Button>
    </main>
  );
}
