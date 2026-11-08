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
import { WeeklyWeightForm } from "@/components/weekly-weight-form";
import { Link, redirect } from "@/i18n/navigation";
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

  const [checkInsResult, profileResult, weightResult] = await Promise.all([
    supabase
      .from("daily_check_ins")
      .select("id, checked_on, sleep_hours, sleep_quality, session_effort, digestive_tolerance, notes, check_in_discomforts(zone, intensity)")
      .eq("user_id", auth.user.id)
      .order("checked_on", { ascending: false })
      .limit(RECENT_DAYS),
    supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone").eq("id", auth.user.id).maybeSingle(),
    // The latest weight in kg, for the weekly reminder
    supabase
      .from("body_metrics")
      .select("id, measured_on, weight_kg")
      .eq("user_id", auth.user.id)
      .not("weight_kg", "is", null)
      .order("measured_on", { ascending: false })
      .limit(1),
  ]);
  // A failed query is an outage: an empty list would invite the person to enter the day again
  for (const result of [checkInsResult, profileResult, weightResult]) {
    if (result.error) throw new Error("check-in unavailable");
  }

  const checkIns = parseRows(checkInRowSchema, checkInsResult.data);
  const profile = profileRowSchema.safeParse(profileResult.data);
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
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-md flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="text-sm text-neutral-600">{t("intro")}</p>

      <aside aria-labelledby="check-in-notice" className="rounded border border-neutral-500 bg-neutral-50 px-4 py-3 text-sm">
        <h2 id="check-in-notice" className="font-medium">
          {t("noticeTitle")}
        </h2>
        <p className="mt-1">{t("notice")}</p>
      </aside>

      {error === "delete_failed" ? (
        <p role="alert" className="text-sm text-red-700">
          {t("errors.delete_failed")}
        </p>
      ) : null}

      <form method="get" className="flex flex-col gap-2 rounded border border-neutral-300 px-4 py-3">
        <label htmlFor="day" className="text-sm font-medium">
          {t("dayPicker")}
        </label>
        <div className="flex flex-wrap items-center gap-2">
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
            className="min-h-11 rounded border border-neutral-500 px-3 py-2 text-base"
          />
          <button type="submit" className="min-h-11 rounded border border-neutral-900 px-4">
            {t("dayPickerShow")}
          </button>
        </div>
        <p id="day-help" className="text-xs text-neutral-600">
          {t("dayPickerHelp", { days: CHECK_IN_MAX_DAYS_BACK })}
        </p>
        {dayOutOfWindow ? (
          <p id="day-error" role="alert" className="text-sm text-red-700">
            {t("dayOutOfWindow", { days: CHECK_IN_MAX_DAYS_BACK })}
          </p>
        ) : null}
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
        reminderDue={weightReminderDue(latestWeight?.measured_on ?? null, today)}
        lastWeight={
          latestWeight
            ? { text: formatWeight(displayWeight(latestWeight.weight_kg, weightUnit), weightUnit), day: formatShortDay(latestWeight.measured_on, locale) }
            : null
        }
      />

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">{t("recentTitle")}</h2>
        {checkIns.length === 0 ? (
          <p className="text-sm text-neutral-600">{t("empty")}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {checkIns.map((item) => (
              <li key={item.id} className="rounded border border-neutral-200 px-4 py-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium">
                    {formatDay(item.checked_on, locale)}
                    {item.checked_on === today ? ` · ${t("today")}` : ""}
                  </p>
                  <RemoveCheckIn checkInId={item.id} dayLabel={formatDay(item.checked_on, locale)} />
                </div>
                {summary(item).length > 0 ? <p className="mt-1">{summary(item).join(" · ")}</p> : null}
                {item.check_in_discomforts.length > 0 ? (
                  <p className="mt-1">
                    {sortDiscomforts(item.check_in_discomforts)
                      .map((discomfort) => t("summary.discomfort", { zone: t(`zones.${discomfort.zone}`), intensity: discomfort.intensity }))
                      .join(" · ")}
                  </p>
                ) : null}
                {item.notes ? <p className="mt-1 whitespace-pre-wrap text-neutral-700">{item.notes}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Link href="/app" className="inline-flex min-h-11 items-center text-sm underline">
        {t("back")}
      </Link>
    </main>
  );
}
