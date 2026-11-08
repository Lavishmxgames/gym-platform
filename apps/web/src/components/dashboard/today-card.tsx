import { useLocale, useTranslations } from "next-intl";
import { formatShortDay } from "@/lib/format";
import { startPlannedWorkoutAction } from "@/app/actions/workouts";
import { Button } from "@/components/ui/button";
import { StatusPill } from "./status-pill";
import type { TodayLine, TodayModel, TodayWorkout } from "./types";

const eyebrow = "text-sm font-semibold uppercase tracking-widest text-sky";
const lightPanel = "flex flex-col gap-4 rounded-3xl border-2 border-dashed border-royal p-6 text-gray sm:p-7";

/**
 * Today's workout. Two separate regions: what the program PRESCRIBES (with the load from the current one rep max) and
 * what the person PERFORMED today. They are never merged into one line, see the project rule in CLAUDE.md.
 */
export function TodayCard({ model }: { model: TodayModel }) {
  const t = useTranslations("Dashboard.today");
  const locale = useLocale();
  const { program, week, workouts } = model;

  if (program === null) {
    return (
      <section aria-labelledby="today-title" className={lightPanel}>
        <h2 id="today-title" className="text-2xl font-bold text-ink">
          {t("noProgramTitle")}
        </h2>
        <p className="max-w-prose text-base">{t("noProgramText")}</p>
        <Button href="/app/programs" className="self-start">
          {t("createProgram")}
        </Button>
      </section>
    );
  }

  if (week.kind === "upcoming") {
    return (
      <section aria-labelledby="today-title" className={lightPanel}>
        <h2 id="today-title" className="text-2xl font-bold text-ink">
          {t("title")}
        </h2>
        <p className="max-w-prose text-base">{t("startsOn", { day: formatShortDay(week.startsOn, locale) })}</p>
        <Button href={`/app/programs/${program.id}`} variant="secondary" className="self-start">
          {t("openProgram")}
        </Button>
      </section>
    );
  }

  if (week.kind !== "week" || workouts.length === 0) {
    const rest = week.kind === "week";
    return (
      <section aria-labelledby="today-title" className={lightPanel}>
        <h2 id="today-title" className="text-2xl font-bold text-ink">
          {rest ? t("restTitle") : t("title")}
        </h2>
        <p className="max-w-prose text-base">{rest ? t("restText") : week.kind === "ended" ? t("endedText") : t("noWeeksText")}</p>
        <Button href={rest ? `/app/programs/${program.id}` : "/app/programs"} variant="secondary" className="self-start">
          {rest ? t("openProgram") : t("openPrograms")}
        </Button>
      </section>
    );
  }

  return (
    <section aria-labelledby="today-title" className="on-dark flex flex-col gap-6 rounded-3xl bg-navy p-6 text-stone sm:p-7">
      <div className="flex flex-col gap-1">
        <h2 id="today-title" className={eyebrow}>
          {t("title")}
        </h2>
        <p className="text-sm text-tint">{t("program", { name: program.name })}</p>
        {week.fromStart ? null : <p className="text-sm text-tint">{t("firstWeekNote")}</p>}
      </div>
      {workouts.map((workout) => (
        <WorkoutBlock key={workout.id} workout={workout} />
      ))}
    </section>
  );
}

function WorkoutBlock({ workout }: { workout: TodayWorkout }) {
  const t = useTranslations("Dashboard.today");
  const prescribedId = `prescribed-${workout.id}`;
  const performedId = `performed-${workout.id}`;
  return (
    <div className="flex flex-col gap-5">
      <h3 className="font-display text-3xl font-bold tracking-tight text-surface">{workout.title}</h3>
      {workout.lines.length === 0 ? (
        <p className="text-base">{t("noLines")}</p>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          <section aria-labelledby={prescribedId} className="flex flex-col gap-3">
            <div>
              <h4 id={prescribedId} className={eyebrow}>
                {t("prescribedTitle")}
              </h4>
              <p className="text-sm text-tint">{t("prescribedNote")}</p>
            </div>
            <ol className="flex flex-col gap-3">
              {workout.lines.map((line) => (
                <li key={line.id} className="flex min-h-11 flex-col gap-0.5">
                  <span className="text-base font-semibold text-surface">{line.name}</span>
                  <span className="text-base">{line.prescribed || t("noPrescription")}</span>
                </li>
              ))}
            </ol>
          </section>
          <section aria-labelledby={performedId} className="flex flex-col gap-3">
            <div>
              <h4 id={performedId} className={eyebrow}>
                {t("performedTitle")}
              </h4>
              <p className="text-sm text-tint">{t("performedNote")}</p>
            </div>
            <ol className="flex flex-col gap-3">
              {workout.lines.map((line) => (
                <PerformedLine key={line.id} line={line} />
              ))}
            </ol>
          </section>
        </div>
      )}
      <Actions workout={workout} />
    </div>
  );
}

function PerformedLine({ line }: { line: TodayLine }) {
  const t = useTranslations("Dashboard.today");
  const partial = line.state === "pending" && line.done > 0;
  return (
    <li className="flex min-h-11 flex-col gap-1">
      <span className="text-base font-semibold text-surface">{line.name}</span>
      <span className="text-base">{line.performed.length > 0 ? line.performed.join(" · ") : t("nothingLogged")}</span>
      <StatusPill state={line.state} tone="dark">
        {line.state === "done" ? t("done") : partial ? `${t("pending")}, ${t("setsOfTotal", { done: line.done, total: line.planned ?? line.done })}` : t("pending")}
      </StatusPill>
    </li>
  );
}

function Actions({ workout }: { workout: TodayWorkout }) {
  const t = useTranslations("Dashboard.today");
  if (workout.logId !== null) {
    return (
      <Button href={`/app/log/${workout.logId}`} variant="accent" className="self-start">
        {t("openLog")}
      </Button>
    );
  }
  if (!workout.canLog) return <p className="text-sm text-tint">{t("noLogHere")}</p>;
  return (
    <form action={startPlannedWorkoutAction} className="self-start">
      <input type="hidden" name="workoutId" value={workout.id} />
      <input type="hidden" name="programId" value={workout.programId} />
      <Button type="submit" variant="accent">
        {t("logSets")}
      </Button>
    </form>
  );
}
