import { dayInTimeZone, isValidTimeZone, profileRowSchema } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { ProgramList } from "@/components/programs/program-list";
import { RoutinesNav } from "@/components/programs/routines-nav";
import type { ActiveProgramModel, ListProgram, Loaded, ProgramListModel } from "@/components/programs/types";
import { Button } from "@/components/ui/button";
import { AlertIcon } from "@/components/ui/icons";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { TextLink } from "@/components/ui/text-link";
import { redirect } from "@/i18n/navigation";
import { traceBlock } from "@/lib/block-trace";
import { currentProgramWeek } from "@/lib/dashboard-data";
import { programRowSchema } from "@/lib/program-data";
import { programProgress, progressPlanSchema } from "@/lib/programs-view";
import { requireConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string }>;
};

const LIST_COLUMNS = "id, name, goal, status, origin, created_at, starts_on, ends_on, program_weeks(week_number)";

const listRowSchema = programRowSchema.extend({ program_weeks: z.array(z.object({ week_number: z.number().int() })) });

/** Only what the progress of the active program needs: its sessions with the ids of their lines, to know which can be logged */
const PLAN_COLUMNS = "program_weeks(week_number, workouts(id, weekday, title, kind, workout_sections(position, workout_exercises(id))))";

/** Most finished workouts read to count the ones of the active program, ids only */
const FINISHED_LIMIT = 1000;

const logRowSchema = z.object({ workout_id: z.uuid().nullable() });

/**
 * Routines, Programs: the active program large and first, drafts as quiet rows and finished programs folded away. The queries
 * are limited to the own rows: a coach with consent can read the programs of a client through row level security, and those
 * are not listed here as if they were theirs. Each block fails on its own: the list failing turns the list into an error state
 * with a retry link (an empty list would invite the person to create the program again), the progress of the active card
 * failing leaves its name and week and says the rest could not load. A failed block is traced with its name and error code only.
 */
export default async function ProgramsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { error } = await searchParams;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);
  const userId = auth.user.id;

  // Today decides the week of the active program, and it is the day of the person: without the profile it is not known
  const profileResult = await supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone").eq("id", userId).maybeSingle();
  if (profileResult.error) throw new Error("programs unavailable");
  const profile = profileRowSchema.safeParse(profileResult.data);
  const zone = profile.success && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC";
  const today = dayInTimeZone(zone);

  // The database caps a person at 20 routines (migrations 0011 and 0021), so 100 is never reached. Keep it at or above that cap: a lower one
  // would silently drop the oldest routines from the list
  const listResult = await supabase.from("programs").select(LIST_COLUMNS).eq("user_id", userId).order("created_at", { ascending: false }).limit(100);
  const parsedList = listResult.error ? null : z.array(listRowSchema).safeParse(listResult.data ?? []);
  if (listResult.error) traceBlock("programs", listResult.error);
  else if (parsedList && !parsedList.success) traceBlock("programs", { code: "invalid_shape" });

  let model: Loaded<ProgramListModel> = { ok: false };
  if (parsedList?.success) {
    const toListProgram = (row: z.infer<typeof listRowSchema>): ListProgram => ({
      id: row.id,
      name: row.name,
      status: row.status,
      weeks: row.program_weeks.length,
      startsOn: row.starts_on,
      endsOn: row.ends_on,
      createdOn: row.created_at.slice(0, 10),
    });
    const rows = parsedList.data;
    const activeRow = rows.find((row) => row.status === "active") ?? null;

    let active: ActiveProgramModel | null = null;
    if (activeRow) {
      const [planResult, logsResult] = await Promise.all([
        supabase.from("programs").select(PLAN_COLUMNS).eq("id", activeRow.id).eq("user_id", userId).maybeSingle(),
        // The finished workouts that point at a session of this program, the program asked for through its weeks and sessions
        supabase
          .from("workout_logs")
          .select("workout_id, workouts!inner(program_weeks!inner(program_id))")
          .eq("user_id", userId)
          .not("ended_at", "is", null)
          .eq("workouts.program_weeks.program_id", activeRow.id)
          .limit(FINISHED_LIMIT),
      ]);
      const plan = planResult.error ? null : progressPlanSchema.safeParse(planResult.data);
      const logs = logsResult.error ? null : z.array(logRowSchema).safeParse(logsResult.data ?? []);
      for (const [block, failure] of [
        ["program-plan", planResult.error ?? (plan && !plan.success ? { code: "invalid_shape" } : null)],
        ["finished-workouts", logsResult.error ?? (logs && !logs.success ? { code: "invalid_shape" } : null)],
      ] as const) {
        if (failure) traceBlock(block, failure);
      }
      const startsOn = activeRow.starts_on;
      active = {
        program: toListProgram(activeRow),
        week: currentProgramWeek(
          startsOn,
          today,
          activeRow.program_weeks.map((week) => week.week_number),
        ),
        progress:
          plan?.success && logs?.success
            ? { ok: true, value: programProgress({ startsOn, today, plan: plan.data, finished: new Set(logs.data.flatMap((row) => (row.workout_id ? [row.workout_id] : []))) }) }
            : { ok: false },
      };
    }

    model = {
      ok: true,
      value: {
        active,
        drafts: rows.filter((row) => row.status === "draft").map(toListProgram),
        finished: rows.filter((row) => row.status === "finished").map(toListProgram),
      },
    };
  }

  const t = await getTranslations("Programs.list");

  return (
    <Page>
      <PageHeader
        title={t("title")}
        intro={t("intro")}
        action={
          <>
            <Button href="/app/programs/new">
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true" focusable="false" className="mr-2 shrink-0">
                <path d="M9 3.5v11M3.5 9h11" />
              </svg>
              {t("newProgram")}
            </Button>
            <TextLink href="/app/programs/import" className="justify-center sm:ml-4">
              {t("import")}
            </TextLink>
          </>
        }
      />
      <RoutinesNav current="programs" />
      {error === "delete_failed" ? (
        <p role="alert" className="flex items-start gap-2 text-base text-ink">
          <AlertIcon className="mt-0.5 text-danger" />
          {t("deleteFailed")}
        </p>
      ) : null}
      <ProgramList model={model} />
    </Page>
  );
}
