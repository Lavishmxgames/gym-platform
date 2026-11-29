import { z } from "zod";
import { getTranslations } from "next-intl/server";
import { startWorkoutAction } from "@/app/actions/workouts";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { quietRowClass } from "@/components/ui/card";
import { FormMessage } from "@/components/ui/field";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { TextLink } from "@/components/ui/text-link";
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

  const columns = "id, workout_id, performed_on, started_at, ended_at, set_logs(id)";
  // The open log is read on its own: dated in the past (issue 325) it can fall outside the latest ones, and it must stay reachable
  const [recent, openLog] = await Promise.all([
    supabase.from("workout_logs").select(columns).eq("user_id", auth.user.id).order("performed_on", { ascending: false }).order("started_at", { ascending: false }).limit(20),
    supabase.from("workout_logs").select(columns).eq("user_id", auth.user.id).is("ended_at", null).limit(1),
  ]);
  // A failed query is an outage, not an empty list: showing "no workouts" would hide the problem
  if (recent.error || openLog.error) throw new Error("workout list unavailable");
  const latest = parseRows(workoutListRowSchema, recent.data);
  const missing = parseRows(workoutListRowSchema, openLog.data).filter((log) => !latest.some((row) => row.id === log.id));
  const logs = [...missing, ...latest];

  const t = await getTranslations("Log");

  return (
    <Page>
      <PageHeader
        title={t("title")}
        action={
          <form action={startWorkoutAction} className="flex flex-col sm:flex-row">
            <Button type="submit" className="w-full sm:w-auto">
              {t("start")}
            </Button>
          </form>
        }
      />
      {error === "start_failed" || error === "open_workout" ? (
        <div role="alert" className="flex flex-col items-start gap-1">
          <FormMessage tone="error" size="base">
            {t(`errors.${error}`)}
          </FormMessage>
          {error === "open_workout" && openId.success ? <TextLink href={`/app/log/${openId.data}`}>{t("openWorkoutLink")}</TextLink> : null}
        </div>
      ) : null}

      {logs.length === 0 ? (
        <p className="text-base text-gray">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col border-t border-gray/25">
          {logs.map((log) => (
            <li key={log.id}>
              <Link href={`/app/log/${log.id}`} className={`${quietRowClass} flex-wrap justify-between gap-x-4 gap-y-1 text-ink no-underline hover:bg-tint`}>
                <span className="text-row font-semibold">{formatDay(log.performed_on, locale)}</span>
                <span className="text-sm text-gray">
                  {t("setCount", { count: log.set_logs.length })}
                  {log.ended_at ? "" : ` · ${t("inProgress")}`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <BackLink href="/app">{t("back")}</BackLink>
    </Page>
  );
}
