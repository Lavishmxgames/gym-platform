import {
  CHECK_IN_NOTES_MAX,
  checkInRowSchema,
  dayInTimeZone,
  isValidTimeZone,
  profileRowSchema,
  sortDiscomforts,
  type CheckInRow,
} from "@gym/shared";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CheckInForm } from "@/components/check-in-form";
import { RemoveCheckIn } from "@/components/remove-check-in";
import { Link, redirect } from "@/i18n/navigation";
import { formatDay } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { parseRows } from "@/lib/workout-data";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string }>;
};

const RECENT_DAYS = 14;

/**
 * Daily check-in of the signed in person: sleep, how hard the session felt and discomfort. It is health
 * data entered by the person and only they can read it, the database enforces that with row level security
 * and the queries name the own person as well. The screen gives no medical advice.
 */
export default async function CheckInPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { error } = await searchParams;
  setRequestLocale(locale);

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }

  const [checkInsResult, profileResult] = await Promise.all([
    supabase
      .from("daily_check_ins")
      .select("id, checked_on, sleep_hours, sleep_quality, session_effort, notes, check_in_discomforts(zone, intensity)")
      .eq("user_id", auth.user.id)
      .order("checked_on", { ascending: false })
      .limit(RECENT_DAYS),
    supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone").eq("id", auth.user.id).maybeSingle(),
  ]);
  // A failed query is an outage: an empty list would invite the person to enter the day again
  for (const result of [checkInsResult, profileResult]) {
    if (result.error) throw new Error("check-in unavailable");
  }

  const checkIns = parseRows(checkInRowSchema, checkInsResult.data);
  const profile = profileRowSchema.safeParse(profileResult.data);
  // Without a usable time zone UTC decides which day is today, and the screen says so
  const timeZoneFallback = !(profile.success && isValidTimeZone(profile.data.timezone));
  const zone = profile.success && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC";
  const today = dayInTimeZone(zone);
  const todays = checkIns.find((item) => item.checked_on === today) ?? null;
  const t = await getTranslations("CheckIn");

  function summary(item: CheckInRow): string[] {
    const parts: string[] = [];
    if (item.sleep_hours !== null) parts.push(t("summary.sleepHours", { hours: item.sleep_hours }));
    if (item.sleep_quality !== null) parts.push(t("summary.sleepQuality", { quality: t(`quality.${item.sleep_quality}`) }));
    if (item.session_effort !== null) parts.push(t("summary.sessionEffort", { effort: item.session_effort }));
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

      <CheckInForm
        defaults={
          todays
            ? {
                sleepHours: todays.sleep_hours,
                sleepQuality: todays.sleep_quality,
                sessionEffort: todays.session_effort,
                notes: todays.notes,
                discomforts: sortDiscomforts(todays.check_in_discomforts),
              }
            : null
        }
        notesMax={CHECK_IN_NOTES_MAX}
        shownDay={today}
        timeZone={zone}
        timeZoneFallback={timeZoneFallback}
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
