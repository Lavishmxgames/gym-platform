import { arrangeGroups, dayInTimeZone, groupOf, isValidTimeZone, profileRowSchema, programStartWindow, shiftDay } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ProgramActivation } from "@/components/program-activation";
import { ProgramStatus } from "@/components/program-status";
import { ProgramAbout } from "@/components/programs/program-about";
import { DayDetail, DayStrip, WeekContext, WeekPicker } from "@/components/programs/program-view";
import type { DayCell, Loaded, SessionSummary, WeekChoice, WeekModel } from "@/components/programs/types";
import { BackLink } from "@/components/ui/back-link";
import { BlockError } from "@/components/ui/block-error";
import { Card } from "@/components/ui/card";
import { AlertIcon } from "@/components/ui/icons";
import { Page } from "@/components/ui/page";
import { Section } from "@/components/ui/section";
import { TextLink } from "@/components/ui/text-link";
import { redirect } from "@/i18n/navigation";
import { traceBlock } from "@/lib/block-trace";
import { formatDay, formatDayMonth, weekdayName, weekdayNarrow } from "@/lib/format";
import { joinSentences } from "@/lib/join-sentences";
import { phaseRowSchema, programRowSchema, weekNumberRowSchema } from "@/lib/program-data";
import { buildProgramDays, canLogSession, isNote, orderedSections, parseWeekday, pickWeek, pickWeekday, weekIndex, weekStart } from "@/lib/programs-view";
import { requireConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";
import { currentProgramWeek } from "@/lib/dashboard-data";
import { parseRows } from "@/lib/workout-data";

type Props = {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ week?: string | string[]; day?: string | string[]; error?: string; open?: string }>;
};

/** One week with its sessions, blocks and the count of lines in each block. No prescription is read here, the session page shows it */
const WEEK_COLUMNS =
  "id, notes, core_level, label, target_run_km, week_number, workouts(id, weekday, title, kind, workout_sections(id, position, label, kind, duration_minutes, workout_exercises(id, position, sets, reps_min, group_label, group_position, group_rounds, group_rest_seconds)))";

const weekSchema = z.object({
  id: z.uuid(),
  week_number: z.number().int(),
  notes: z.string().nullable(),
  core_level: z.number().int().min(1).max(10).nullable().default(null),
  label: z.string().nullable().default(null),
  target_run_km: z.coerce.number().nullable().default(null),
  workouts: z.array(
    z.object({
      id: z.uuid(),
      weekday: z.number().int(),
      title: z.string(),
      kind: z.string(),
      workout_sections: z.array(
        z.object({
          id: z.uuid(),
          position: z.number().int(),
          label: z.string(),
          kind: z.string(),
          duration_minutes: z.number().int().nullable(),
          workout_exercises: z.array(z.object({ id: z.uuid(), position: z.number().int().default(0), sets: z.number().int().nullable(), reps_min: z.number().int().nullable(), group_label: z.string().nullish(), group_position: z.number().int().nullish(), group_rounds: z.number().int().nullish(), group_rest_seconds: z.number().int().nullish() })),
        }),
      ),
    }),
  ),
});

const finishedLogSchema = z.object({ workout_id: z.uuid().nullable() });

/**
 * One program: header, the activation panel for a draft, the week picker, the seven days and ONE day at a time, and what the week
 * says about itself. This shows what is PRESCRIBED, never what was done: the only thing read from the logs is which sessions have a
 * finished workout, to tell Done from Pending. The week and the day are in the address (`?week=3&day=2`), so it is all rendered on
 * the server and a link is all it takes to move.
 *
 * The program is asked for first, with the owner in the query: someone else's id gives 404 and nothing else is read. The program,
 * its list of weeks and the profile (which gives today in the time zone of the person) stop the page when they fail. Every other
 * block fails on its own, with an error state and a retry link: the week, its phase, the finished workouts and the activation
 * panel (which needs to know the other active program, because activating this one finishes it, and says so first).
 */
export default async function ProgramPage({ params, searchParams }: Props) {
  const { locale, id } = await params;
  const { week, day, error, open } = await searchParams;
  const openId = z.uuid().safeParse(open);
  const startError = error === "start_failed" || error === "open_workout" ? error : null;
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);
  const userId = auth.user.id;

  // Any failed query of the core is an outage, "not found" or an empty week would hide it
  const programResult = await supabase
    .from("programs")
    .select("id, name, goal, status, origin, created_at, starts_on, ends_on")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (programResult.error) throw new Error("program unavailable");
  const program = programRowSchema.safeParse(programResult.data);
  if (!program.success) notFound();

  const [phasesResult, weeksResult, profileResult, otherActiveResult] = await Promise.all([
    supabase.from("program_phases").select("id, name, kind, first_week, last_week").eq("program_id", id).order("first_week"),
    supabase.from("program_weeks").select("week_number, phase_id").eq("program_id", id).order("week_number"),
    supabase.from("profiles").select("display_name, locale, weight_unit, distance_unit, timezone").eq("id", userId).maybeSingle(),
    // The program that is active now, if it is another one: activating this one would finish it, and the person is told first
    program.data.status === "draft"
      ? supabase.from("programs").select("id, name").eq("user_id", userId).eq("status", "active").neq("id", id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  for (const result of [weeksResult, profileResult]) {
    if (result.error) throw new Error("program unavailable");
  }
  if (phasesResult.error) traceBlock("phases", phasesResult.error);
  if (otherActiveResult.error) traceBlock("other-active-program", otherActiveResult.error);
  // No row is legitimate (nothing else is active). A row that does not fit its shape fails closed like an error: activating this
  // one would finish that routine and the person would not be told
  const otherActive = z.object({ id: z.uuid(), name: z.string() }).safeParse(otherActiveResult.data);
  const otherActiveInvalid = !otherActiveResult.error && otherActiveResult.data !== null && otherActiveResult.data !== undefined && !otherActive.success;
  if (otherActiveInvalid) traceBlock("other-active-program", { code: "invalid_shape" });
  const activationFailed = Boolean(otherActiveResult.error) || otherActiveInvalid;

  const weekRows = parseRows(weekNumberRowSchema, weeksResult.data);
  const weekNumbers = weekRows.map((row) => row.week_number).sort((a, b) => a - b);

  // Today in the time zone of the person (UTC without a usable one), the same rule as the dashboard and the database
  const profile = profileRowSchema.safeParse(profileResult.data);
  const zone = profile.success && isValidTimeZone(profile.data.timezone) ? profile.data.timezone : "UTC";
  const today = dayInTimeZone(zone);
  const startWindow = programStartWindow(today, weekNumbers.length);
  // A draft is not dated: it has no day that is today, and nothing is "not done"
  const startsOn = program.data.status === "draft" ? null : program.data.starts_on;
  // A dated routine that is going on opens on its CURRENT week when the address names no valid one, the first week otherwise
  const current = currentProgramWeek(startsOn, today, weekNumbers);
  const currentNumber = program.data.status === "active" && current.kind === "week" && current.fromStart ? weekNumbers[current.position - 1] : undefined;
  const selected = pickWeek(week, weekNumbers, currentNumber);

  let weekResult: { data: unknown; error: { code?: string } | null } = { data: null, error: null };
  let finishedResult: { data: unknown; error: { code?: string } | null } = { data: [], error: null };
  if (selected !== undefined) {
    weekResult = await supabase.from("program_weeks").select(WEEK_COLUMNS).eq("program_id", id).eq("week_number", selected).maybeSingle();
    // Which sessions of this week have a finished workout. Only for a program that has dates, a draft has nothing to be done
    if (startsOn !== null && !weekResult.error && weekResult.data) {
      const ids = z.object({ workouts: z.array(z.object({ id: z.uuid() })) }).safeParse(weekResult.data);
      const sessionIds = ids.success ? ids.data.workouts.map((workout) => workout.id) : [];
      finishedResult =
        sessionIds.length > 0
          ? await supabase.from("workout_logs").select("workout_id").eq("user_id", userId).not("ended_at", "is", null).in("workout_id", sessionIds).limit(500)
          : { data: [], error: null };
    }
  }
  if (weekResult.error) traceBlock("program-week", weekResult.error);
  if (finishedResult.error) traceBlock("finished-workouts", finishedResult.error);

  const t = await getTranslations("Programs");
  const tp = await getTranslations("Programs.program");

  // A week removed between the two queries is an empty week, not an error. A row that does not fit its schema is an error
  const parsedWeek = weekResult.error || weekResult.data === null || weekResult.data === undefined ? null : weekSchema.safeParse(weekResult.data);
  if (parsedWeek && !parsedWeek.success) traceBlock("program-week", { code: "invalid_shape" });
  const weekFailed = Boolean(weekResult.error || (parsedWeek && !parsedWeek.success));
  const finishedLogs = finishedResult.error ? null : z.array(finishedLogSchema).safeParse(finishedResult.data ?? []);
  // Unknown (null) when the logs could not be read: the days then say which have a session and nothing about done or not done
  const finishedIds: ReadonlySet<string> | null = startsOn === null || !finishedLogs?.success ? null : new Set(finishedLogs.data.flatMap((row) => (row.workout_id ? [row.workout_id] : [])));

  const index = selected === undefined ? -1 : weekIndex(weekNumbers, selected);

  const phases = phasesResult.error ? null : parseRows(phaseRowSchema, phasesResult.data);
  const phaseOfWeek = (number: number) => {
    const phaseId = weekRows.find((row) => row.week_number === number)?.phase_id;
    return phases?.find((phase) => phase.id === phaseId) ?? phases?.find((phase) => phase.first_week <= number && number <= phase.last_week) ?? null;
  };

  const capital = (text: string) => text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);

  function buildWeek(): Loaded<WeekModel> {
    if (selected === undefined || weekFailed) return { ok: false };
    const row = parsedWeek?.success ? parsedWeek.data : null;
    // A week that was removed in between is an empty week
    const workouts = row?.workouts ?? [];
    const days = buildProgramDays({ startsOn, index, sessions: workouts, finished: finishedIds, today });
    const chosen = pickWeekday(parseWeekday(day), days, today);
    const chosenDay = days.find((entry) => entry.weekday === chosen) ?? days[0]!;
    const cells: DayCell[] = days.map((entry) => ({
      weekday: entry.weekday,
      day: entry.day,
      name: capital(weekdayName(entry.weekday, locale)),
      narrow: weekdayNarrow(entry.weekday, locale).toLocaleUpperCase(locale),
      number: entry.day ? Number(entry.day.slice(8)) : null,
      status: entry.status,
      titles: entry.sessions.map((session) => session.title),
      selected: entry.weekday === chosen,
    }));
    const sessions: SessionSummary[] = workouts
      .filter((workout) => workout.weekday === chosen)
      .map((workout) => ({
        id: workout.id,
        title: workout.title,
        canLog: canLogSession(workout),
        state:
          finishedIds === null || chosenDay.day === null
            ? null
            : finishedIds.has(workout.id)
              ? "done"
              : chosenDay.day < today
                ? "missed"
                : "pending",
        blocks: orderedSections(workout.workout_sections).map((section, position) => ({
          id: section.id,
          number: position + 1,
          label: section.label,
          minutes: section.duration_minutes,
          exercises: section.workout_exercises.filter((line) => !isNote(line)).length,
          notes: section.workout_exercises.filter(isNote).length,
          groups: arrangeGroups([...section.workout_exercises].sort((a, b) => a.position - b.position), groupOf).filter((entry) => entry.kind === "group").length,
        })),
      }));
    const phase = phaseOfWeek(selected);
    const start = weekStart(startsOn, index);
    return {
      ok: true,
      value: {
        number: selected,
        days: cells,
        selected: { name: capital(chosenDay.day ? formatDay(chosenDay.day, locale) : weekdayName(chosen, locale)), isToday: chosenDay.day === today, sessions },
        range: start ? { from: start, to: shiftDay(start, 6) } : null,
        sessionsInWeek: workouts.length,
        context: {
          phase: phases === null ? { ok: false } : { ok: true, value: phase ? { name: phase.name, first: phase.first_week, last: phase.last_week } : null },
          label: row?.label ?? null,
          notes: row?.notes ?? null,
          runKm: row?.target_run_km ?? null,
          coreLevel: row?.core_level ?? null,
        },
      },
    };
  }
  const weekModel = weekNumbers.length === 0 ? null : buildWeek();

  const choices: WeekChoice[] = weekNumbers.map((number, position) => ({ number, start: weekStart(startsOn, position), current: number === currentNumber }));
  const status = program.data.status;

  // The line under the title: the goal and what the program has, and the start or the end
  const facts = [
    program.data.goal,
    t("program.weeksCount", { count: weekNumbers.length }),
    status === "finished" && program.data.ends_on ? t("program.endedOn", { date: formatDayMonth(program.data.ends_on, locale) }) : null,
    status === "active" && program.data.starts_on ? (program.data.starts_on > today ? t("program.startsOn", { date: formatDayMonth(program.data.starts_on, locale) }) : t("program.startedOn", { date: formatDayMonth(program.data.starts_on, locale) })) : null,
  ].filter((part): part is string => Boolean(part));

  const activation =
    status === "finished" ? null : activationFailed ? (
      <Section id="activation" title={status === "draft" ? t("activation.title") : t("activation.startTitle")}>
        <Card level="secondary">
          <BlockError message={tp("activationError")} retry={tp("retry")} href={`/app/programs/${id}`} />
        </Card>
      </Section>
    ) : (
      <ProgramActivation
        programId={program.data.id}
        status={status}
        startsOn={program.data.starts_on}
        today={today}
        min={startWindow.min}
        max={startWindow.max}
        otherActiveName={otherActive.success ? otherActive.data.name : null}
      />
    );

  return (
    <Page>
      <div className="flex flex-col gap-2">
        <BackLink href="/app/programs">{tp("back")}</BackLink>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className="min-w-0 text-title font-bold tracking-tight text-ink [overflow-wrap:anywhere] sm:text-title-md lg:text-title-lg">{program.data.name}</h1>
            <ProgramStatus status={status}>{t(`status.${status}`)}</ProgramStatus>
          </div>
          <p className="max-w-prose text-base text-gray">{joinSentences(facts)}</p>
        </div>
      </div>

      {startError ? (
        <p role="alert" className="flex flex-wrap items-start gap-x-2 text-base text-ink">
          <AlertIcon className="mt-0.5 text-danger" />
          <span>{t(`errors.${startError}`)}</span>
          {startError === "open_workout" && openId.success ? <TextLink href={`/app/log/${openId.data}`}>{t("openWorkoutLink")}</TextLink> : null}
        </p>
      ) : null}

      <div className="grid gap-7 sm:gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-10">
        <div className="flex min-w-0 flex-col gap-7 sm:gap-8 lg:gap-10">
          {status === "draft" ? activation : null}
          {weekNumbers.length === 0 ? (
            <Card level="secondary">
              <p className="text-base text-gray">{t("noWeeks")}</p>
            </Card>
          ) : (
            <>
              <WeekPicker programId={id} weeks={choices} selected={selected} />
              {weekModel && selected !== undefined ? (
                <>
                  <DayStrip programId={id} week={selected} model={weekModel} />
                  <DayDetail programId={id} model={weekModel} />
                  <WeekContext programId={id} model={weekModel} />
                </>
              ) : null}
            </>
          )}
          <p className="text-sm text-gray">{t("prescribedNote")}</p>
        </div>
        <div className="flex min-w-0 flex-col gap-7 sm:gap-8">
          <ProgramAbout
            programId={program.data.id}
            name={program.data.name}
            status={status}
            weeks={weekNumbers.length}
            sessionsInWeek={weekModel?.ok ? weekModel.value.sessionsInWeek : null}
            startsOn={program.data.starts_on}
            endsOn={program.data.ends_on}
          />
          {status === "active" ? activation : null}
        </div>
      </div>
    </Page>
  );
}
