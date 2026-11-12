import { z } from "zod";
import { getTranslations } from "next-intl/server";
import { startWorkoutAction } from "@/app/actions/workouts";
import { Link, redirect } from "@/i18n/navigation";
import { formatDay } from "@/lib/format";
import { requireConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";
import { parseRows, workoutListRowSchema } from "@/lib/workout-data";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string; open?: string }>;
};

/**
 * Recent workouts of the signed in person. The query asks for their own explicitly: a coach with consent can
 * read the workouts of a client through row level security, and those must not appear in the personal list.
 */
export default async function LogPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { error, open } = await searchParams;
  const openId = z.uuid().safeParse(open);

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);

  const { data, error: queryError } = await supabase
    .from("workout_logs")
    .select("id, workout_id, performed_on, started_at, ended_at, set_logs(id)")
    .eq("user_id", auth.user.id)
    .order("performed_on", { ascending: false })
    .order("started_at", { ascending: false })
    .limit(20);
  // A failed query is an outage, not an empty list: showing "no workouts" would hide the problem
  if (queryError) throw new Error("workout list unavailable");
  const logs = parseRows(workoutListRowSchema, data);

  const t = await getTranslations("Log");

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>

      <form action={startWorkoutAction}>
        <button type="submit" className="min-h-11 rounded bg-neutral-900 px-4 py-2 text-white">
          {t("start")}
        </button>
      </form>
      {error === "start_failed" || error === "open_workout" ? (
        <p role="alert" className="text-sm text-red-800">
          {t(`errors.${error}`)}
          {error === "open_workout" && openId.success ? (
            <>
              {" "}
              <Link href={`/app/log/${openId.data}`} className="inline-flex min-h-11 items-center underline">
                {t("openWorkoutLink")}
              </Link>
            </>
          ) : null}
        </p>
      ) : null}

      {logs.length === 0 ? (
        <p className="text-sm text-neutral-600">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {logs.map((log) => (
            <li key={log.id}>
              <Link href={`/app/log/${log.id}`} className="flex min-h-11 items-center justify-between rounded border border-neutral-200 px-4 py-3">
                <span>{formatDay(log.performed_on, locale)}</span>
                <span className="text-sm text-neutral-600">
                  {t("setCount", { count: log.set_logs.length })}
                  {log.ended_at ? "" : ` · ${t("inProgress")}`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Link href="/app" className="inline-flex min-h-11 items-center text-sm underline">
        {t("back")}
      </Link>
    </main>
  );
}
