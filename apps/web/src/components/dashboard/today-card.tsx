import { useLocale, useTranslations } from "next-intl";
import { startPlannedWorkoutAction } from "@/app/actions/workouts";
import { GroupCard, PositionTag } from "@/components/group-card";
import { BlockError } from "@/components/ui/block-error";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Section } from "@/components/ui/section";
import { StatusChip, StatusIcon } from "@/components/ui/status-chip";
import { TextLink } from "@/components/ui/text-link";
import { DiscardWorkout } from "@/components/workout/discard-workout";
import { FinishWorkout } from "@/components/workout/finish-workout";
import { formatShortDay } from "@/lib/format";
import type { Loaded, OpenWorkout, TodayLine, TodayModel, TodayWorkout } from "./types";

/**
 * Today's workout, the primary card of the screen and the home of its ONE filled button. Start, or Continue when a log of
 * this session is open, or Continue for another session that is open (then it says so). Never two start buttons.
 * It shows what the program PRESCRIBES, with the prescription as the big number. What was performed lives in the log,
 * the two are never merged (CLAUDE.md): of an open workout the card only counts it, and offers to finish it.
 */
export function TodayCard({ model }: { model: Loaded<TodayModel> }) {
  const t = useTranslations("Dashboard");
  return (
    <Section id="today" title={t("today.title")}>
      {model.ok ? <TodayContent model={model.value} /> : <Card level="secondary"><BlockError message={t("error")} retry={t("retry")} href="/app" /></Card>}
    </Section>
  );
}

function TodayContent({ model }: { model: TodayModel }) {
  const { program, week, workout } = model;
  if (program !== null && week.kind === "week" && workout !== null) return <WorkoutCard model={model} workout={workout} program={program} week={week} />;
  return <EmptyCard model={model} />;
}

/** A day with no workout: no program, one that starts later, one that ended, a rest day. Each says what to do next */
function EmptyCard({ model }: { model: TodayModel }) {
  const t = useTranslations("Dashboard.today");
  const locale = useLocale();
  const { program, week, open } = model;
  let title: string;
  let text: string | null = null;
  let link = { href: "/app/programs", label: t("openPrograms") };
  if (program === null) {
    title = t("noProgramTitle");
    text = t("noProgramText");
    link = { href: "/app/programs", label: t("createProgram") };
  } else if (week.kind === "upcoming") {
    title = t("startsOn", { day: formatShortDay(week.startsOn, locale) });
    link = { href: `/app/programs/${program.id}`, label: t("openProgram") };
  } else if (week.kind === "week") {
    title = t("restTitle");
    text = t("restText");
    link = { href: `/app/programs/${program.id}`, label: t("openProgram") };
  } else {
    title = week.kind === "ended" ? t("endedText") : t("noWeeksText");
  }
  // The one filled button of the screen: continuing an open workout, else creating the first program. The rest are outlined
  const fill = open === null && program === null;
  return (
    <Card level="secondary">
      <div className="flex flex-col gap-1">
        <h3 className="text-card font-semibold text-ink">{title}</h3>
        {text ? <p className="max-w-prose text-base text-gray">{text}</p> : null}
      </div>
      {open ? <p className="text-base text-ink">{open.title === null ? t("openOnlyFree") : t("openOnly", { title: open.title })}</p> : null}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        {open ? (
          <Button href={`/app/log/${open.id}`} variant="primary">
            {t("continueOther")}
          </Button>
        ) : null}
        <Button href={link.href} variant={fill ? "primary" : "secondary"}>
          {link.label}
        </Button>
      </div>
      {open ? <DiscardWorkout logId={open.id} sets={open.sets} tone="light" /> : null}
    </Card>
  );
}

function WorkoutCard({ model, workout, program, week }: { model: TodayModel; workout: TodayWorkout; program: { id: string; name: string }; week: Extract<TodayModel["week"], { kind: "week" }> }) {
  const t = useTranslations("Dashboard.today");
  const locale = useLocale();
  const { action, open, also, finishedLogId } = model;
  const parts = [
    workout.counts.blocks > 0 ? t("blocks", { count: workout.counts.blocks }) : null,
    workout.counts.exercises > 0 ? t("exercises", { count: workout.counts.exercises }) : null,
    workout.counts.notes > 0 ? t("notes", { count: workout.counts.notes }) : null,
    workout.counts.groups > 0 ? t("groups", { count: workout.counts.groups }) : null,
  ].filter((part): part is string => part !== null);
  const summary = new Intl.ListFormat(locale, { type: "conjunction", style: "long" }).format(parts);
  return (
    <Card level="primary">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-sm font-semibold uppercase tracking-[0.1em] text-sky">{week.fromStart ? t("eyebrow", { program: program.name, week: week.position }) : t("eyebrowNoWeek", { program: program.name })}</p>
        {action.kind === "continue" && open ? <StatusChip state="active" tone="dark">{t("activeSets", { count: open.sets })}</StatusChip> : null}
        {action.kind === "finished" ? <StatusChip state="done" tone="dark">{t("finished")}</StatusChip> : null}
      </div>

      <div className="flex flex-col gap-1">
        <h3 className="text-session compact:text-session-lg font-bold tracking-tight text-surface [overflow-wrap:anywhere] [text-wrap:balance]">{workout.title}</h3>
        {summary ? <p className="text-base text-tint">{summary}</p> : null}
        {week.fromStart ? null : <p className="text-sm text-tint">{t("firstWeekNote")}</p>}
      </div>

      {workout.entries.length === 0 ? (
        <p className="text-base text-tint">{t("noLines")}</p>
      ) : (
        <ul className="flex flex-col border-t border-tint/30">
          {workout.entries.map((entry) => {
            if (entry.kind === "line") {
              return (
                <li key={entry.line.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-tint/30 py-3">
                  <LineRow line={entry.line} tone="dark" marker />
                </li>
              );
            }
            const first = entry.lines[0];
            if (!first) return null;
            return (
              <li key={first.id} className="border-b border-tint/30 py-3">
                <GroupCard group={entry.group}>
                  <ul className="flex flex-col rounded-2xl bg-surface">
                    {entry.lines.map((line) => (
                      <li key={line.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-gray/25 px-3 py-3 last:border-b-0">
                        <LineRow line={line} tone="light" />
                      </li>
                    ))}
                  </ul>
                </GroupCard>
              </li>
            );
          })}
          {workout.more > 0 ? <li className="border-b border-tint/30 py-3 text-sm text-tint">{t("more", { count: workout.more })}</li> : null}
        </ul>
      )}

      {also.length > 0 ? <p className="text-sm text-tint">{t("also", { titles: new Intl.ListFormat(locale, { type: "conjunction", style: "long" }).format(also) })}</p> : null}

      <StateText action={action.kind} open={open} workoutTotal={workout.counts.exercises} />

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        {action.kind === "start" ? (
          <form action={startPlannedWorkoutAction} className="w-full sm:w-auto">
            <input type="hidden" name="workoutId" value={workout.id} />
            <input type="hidden" name="programId" value={workout.programId} />
            <Button type="submit" variant="accent" className="w-full sm:w-auto">
              <StatusIcon state="active" className="mr-2.5" />
              {t("start")}
            </Button>
          </form>
        ) : null}
        {(action.kind === "continue" || action.kind === "other") && open ? (
          <Button href={`/app/log/${open.id}`} variant="accent" className="w-full sm:w-auto">
            <StatusIcon state="active" className="mr-2.5" />
            {action.kind === "continue" ? t("continue") : t("continueOther")}
          </Button>
        ) : null}
        {action.kind === "finished" && finishedLogId ? <TextLink href={`/app/log/${finishedLogId}`} tone="dark">{t("seeLog")}</TextLink> : null}
        <TextLink href={`/app/programs/${workout.programId}/sessions/${workout.id}`} tone="dark">
          {t("seeSession")}
        </TextLink>
      </div>
      {/* Only the workout the card is about: finishing another one from here could be taken for finishing this session */}
      {action.kind === "continue" && open?.finish ? (
        <div className="flex flex-col sm:self-start">
          <FinishWorkout logId={open.id} summary={open.finish} tone="dark" pastDay={open.backdated ? open.day : null} />
        </div>
      ) : null}
      {(action.kind === "continue" || action.kind === "other") && open ? <DiscardWorkout logId={open.id} sets={open.sets} tone="dark" /> : null}
      {action.kind === "start" ? <p className="text-sm text-tint">{t("startNote")}</p> : null}
      {action.kind === "none" ? <p className="text-sm text-tint">{t("noLogHere")}</p> : null}
    </Card>
  );
}

/** The sentence that explains the state of the card: when this one was opened, that another is open, or that it is done */
function StateText({ action, open, workoutTotal }: { action: TodayModel["action"]["kind"]; open: OpenWorkout | null; workoutTotal: number }) {
  const t = useTranslations("Dashboard.today");
  if (action === "continue" && open) {
    const values = { time: open.time, started: open.started, total: workoutTotal };
    const text = open.backdated ? t("openedPast", { ...values, day: open.day }) : open.today ? t("openedToday", values) : t("openedEarlier", { ...values, day: open.day });
    return <p className="text-base text-surface">{text}</p>;
  }
  if (action === "other" && open) return <p className="text-base text-surface">{open.title === null ? t("otherOpenFree") : t("otherOpen", { title: open.title })}</p>;
  if (action === "finished") return <p className="text-base text-surface">{t("finishedText")}</p>;
  return null;
}

/** The name and the prescription of a line. On the navy card the text is light, inside a group it sits on a light surface */
function LineRow({ line, tone, marker = false }: { line: TodayLine; tone: "dark" | "light"; marker?: boolean }) {
  const dark = tone === "dark";
  return (
    <>
      <span className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-row font-semibold [overflow-wrap:anywhere] ${dark ? "" : "text-ink"}`}>
        {marker ? <span aria-hidden="true" className="size-2 shrink-0 self-center rounded-full bg-sky" /> : null}
        {line.position ? <PositionTag label={line.position.label} position={line.position.position} /> : null}
        <span className="min-w-0">{line.name}</span>
      </span>
      <span className="flex min-w-0 flex-wrap items-baseline justify-end gap-x-2.5 text-right">
        {line.amount ? <span className={`font-display text-figure font-bold tracking-tight tabular-nums ${dark ? "text-surface" : "text-ink"}`}>{line.amount}</span> : null}
        {line.detail ? <span className={`text-sm [overflow-wrap:anywhere] ${dark ? "text-tint" : "text-gray"}`}>{line.detail}</span> : null}
      </span>
    </>
  );
}
