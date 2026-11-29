import { arrangeGroups } from "@gym/shared";
import { useTranslations } from "next-intl";
import { GroupCard, PositionTag } from "@/components/group-card";
import { startPlannedWorkoutAction } from "@/app/actions/workouts";
import { BlockError } from "@/components/ui/block-error";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { panelTintClass } from "@/components/ui/panel";
import { StatusChip, StatusIcon } from "@/components/ui/status-chip";
import { TextLink } from "@/components/ui/text-link";
import { DiscardWorkout } from "@/components/workout/discard-workout";
import { PastSessionStart } from "./past-session-start";
import type { Loaded, NoteKind, SessionBlockModel, SessionLineModel, StartModel } from "./types";

// The session: the blocks of a day as numbered cards and the start panel. It shows what the program PRESCRIBES. What was performed
// lives in the workout log and is never merged into these cards (CLAUDE.md). Lifts have the prescription as the big number, the
// same one as Today (`prescriptionParts`). Free text lines look different: a light blue fill, an icon and no number.

const frame = "lg:col-start-2 lg:row-start-1 lg:self-start lg:sticky lg:top-8";

/**
 * The start panel with its three states and the ONE filled button of the screen. The state is `todayAction`, the rules of Today:
 * nothing open, this one is open (Continue), another is open (it says so plainly and offers Continue for that one). Never two start
 * buttons: an open workout anywhere wins. Discarding the open workout is a quiet outlined control inside the same panel (issue 155).
 */
export function StartPanel({ model, programId }: { model: Loaded<StartModel>; programId: string }) {
  const t = useTranslations("Programs.session");
  if (!model.ok) {
    return (
      <Card level="secondary" as="section" className={frame}>
        <BlockError message={t("startError")} retry={t("retry")} href={`/app/programs/${programId}`} />
      </Card>
    );
  }
  const { action } = model.value;
  if (action.kind === "continue" && model.value.open) return <ContinuePanel open={model.value.open} />;
  if (action.kind === "other" && model.value.open) return <OtherPanel model={model.value} open={model.value.open} />;
  if (action.kind === "start") return model.value.past ? <PastPanel model={model.value} past={model.value.past} /> : <ReadyPanel model={model.value} />;
  if (action.kind === "finished") {
    return (
      <Card level="secondary" as="section" className={frame}>
        <StatusChip state="done">{t("doneChip")}</StatusChip>
        <h2 className="text-card font-semibold text-ink">{t("doneTitle")}</h2>
        {model.value.finishedLogId ? <TextLink href={`/app/log/${model.value.finishedLogId}`}>{t("seeLog")}</TextLink> : null}
      </Card>
    );
  }
  return (
    <Card level="secondary" as="section" className={frame}>
      <h2 className="text-card font-semibold text-ink">{t("noLogTitle")}</h2>
      <p className="text-base text-gray">{t("noLogText")}</p>
    </Card>
  );
}


function ReadyPanel({ model }: { model: StartModel }) {
  const t = useTranslations("Programs.session");
  return (
    <Card level="secondary" as="section" className={frame}>
      <StatusChip state="pending">{t("readyChip")}</StatusChip>
      <div className="flex flex-col gap-2">
        <h2 className="text-card font-semibold text-ink">{t("readyTitle")}</h2>
        <p className="text-base text-gray">{t("readyText", { title: model.title })}</p>
      </div>
      <form action={startPlannedWorkoutAction}>
        <input type="hidden" name="workoutId" value={model.workoutId} />
        <input type="hidden" name="programId" value={model.programId} />
        <Button type="submit" variant="primary" className="w-full">
          <StatusIcon state="active" className="mr-2.5" />
          {t("start")}
        </Button>
      </form>
    </Card>
  );
}

/** A past session that was not logged: choose its day, then start (issue 325) */
function PastPanel({ model, past }: { model: StartModel; past: NonNullable<StartModel["past"]> }) {
  const t = useTranslations("Programs.session.past");
  return (
    <Card level="secondary" as="section" className={frame}>
      <StatusChip state="pending">{t("chip")}</StatusChip>
      <h2 className="text-card font-semibold text-ink">{t("title")}</h2>
      <PastSessionStart workoutId={model.workoutId} programId={model.programId} past={past} />
      <p className="text-sm text-gray">{t("loadsNote")}</p>
    </Card>
  );
}

function ContinuePanel({ open }: { open: NonNullable<StartModel["open"]> }) {
  const t = useTranslations("Programs.session");
  const values = { time: open.time, started: open.started, total: open.total };
  return (
    <Card level="primary" as="section" className={frame}>
      <StatusChip state="active" tone="dark">
        {t("openChip")}
      </StatusChip>
      <div className="flex flex-col gap-2">
        <h2 className="text-card font-semibold text-surface">{t("openTitle")}</h2>
        <p className="text-base text-surface">
          {open.backdated ? t("openedPast", { ...values, day: open.day }) : open.today ? t("openedToday", values) : t("openedEarlier", { ...values, day: open.day })}
        </p>
      </div>
      <Button href={`/app/log/${open.id}`} variant="accent" className="w-full">
        <StatusIcon state="active" className="mr-2.5" />
        {t("continue")}
      </Button>
      <DiscardWorkout logId={open.id} sets={open.sets} tone="dark" />
    </Card>
  );
}

function OtherPanel({ model, open }: { model: StartModel; open: NonNullable<StartModel["open"]> }) {
  const t = useTranslations("Programs.session");
  return (
    <section className={`${panelTintClass} ${frame}`}>
      <StatusChip state="active" tone="tint">
        {t("otherChip")}
      </StatusChip>
      <div className="flex flex-col gap-2">
        <h2 className="text-card font-semibold text-ink">{t("otherTitle")}</h2>
        <p className="text-base text-ink">
          {open.title === null
            ? t(open.backdated ? "otherTextFreePast" : "otherTextFree", { day: open.day, time: open.time, title: model.title })
            : t(open.backdated ? "otherTextPast" : "otherText", { open: open.title, day: open.day, time: open.time, title: model.title })}
        </p>
      </div>
      <Button href={`/app/log/${open.id}`} variant="primary" className="w-full">
        <StatusIcon state="active" className="mr-2.5" />
        {open.title === null ? t("continueOtherFree") : t("continueOther", { title: open.title })}
      </Button>
      <DiscardWorkout logId={open.id} sets={open.sets} tone="light" />
    </section>
  );
}

/** The numbered blocks of the session, each in its own card */
export function SessionBlocks({ blocks, programId }: { blocks: Loaded<SessionBlockModel[]>; programId: string }) {
  const t = useTranslations("Programs.session");
  if (!blocks.ok) {
    return (
      <Card level="secondary" className="lg:col-start-1 lg:row-start-1">
        <BlockError message={t("blocksError")} retry={t("retry")} href={`/app/programs/${programId}`} />
      </Card>
    );
  }
  if (blocks.value.length === 0) {
    return (
      <Card level="secondary" className="lg:col-start-1 lg:row-start-1">
        <p className="text-base text-gray">{t("noBlocks")}</p>
      </Card>
    );
  }
  return (
    <ol className="flex min-w-0 flex-col gap-7 sm:gap-8 lg:col-start-1 lg:row-start-1">
      {blocks.value.map((block) => (
        <BlockCard key={block.id} block={block} />
      ))}
    </ol>
  );
}

function BlockCard({ block }: { block: SessionBlockModel }) {
  const t = useTranslations("Programs.session");
  const exercises = block.lines.filter((line) => line.kind === "lift").length;
  const notes = block.lines.length - exercises;
  const counts = [exercises > 0 ? t("exercises", { count: exercises }) : null, notes > 0 ? t("notes", { count: notes }) : null].filter((part): part is string => part !== null).join(", ");
  return (
    <li>
      <section aria-labelledby={`block-${block.id}`} className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id={`block-${block.id}`} className="flex min-w-0 items-center gap-3 text-section font-semibold tracking-tight text-ink">
            <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-navy font-display text-base font-bold text-surface">
              {block.number}
            </span>
            <span className="sr-only">{t("blockNumber", { number: block.number })} </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{block.label}</span>
          </h2>
          <p className="shrink-0 text-right text-sm text-gray">{block.minutes !== null ? `${counts || t("emptyBlock")}, ${t("minutes", { minutes: block.minutes })}` : counts}</p>
        </div>
        <Card level="secondary" className="gap-0 p-2 sm:p-2">
          {block.lines.length === 0 ? (
            <p className="p-3 text-base text-gray">{t("emptyBlock")}</p>
          ) : (
            <ul className="flex flex-col">
              {arrangeGroups(block.lines, (line) => line.group ?? null).map((entry) =>
                entry.kind === "line" ? (
                  <li key={entry.item.id} className="border-b border-gray/25 last:border-b-0">
                    {entry.item.kind === "lift" ? <Lift line={entry.item} /> : <Note line={entry.item} />}
                  </li>
                ) : (
                  <li key={entry.items[0]!.id} className="border-b border-gray/25 last:border-b-0">
                    <GroupCard group={entry}>
                      <ul className="flex flex-col rounded-2xl bg-surface">
                        {entry.items.map((line) => (
                          <li key={line.id} className="border-b border-gray/25 last:border-b-0">
                            {line.kind === "lift" ? <Lift line={line} /> : <Note line={line} />}
                          </li>
                        ))}
                      </ul>
                    </GroupCard>
                  </li>
                ),
              )}
            </ul>
          )}
        </Card>
      </section>
    </li>
  );
}

function Lift({ line }: { line: Extract<SessionLineModel, { kind: "lift" }> }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 px-3 py-4">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-row font-semibold text-ink [overflow-wrap:anywhere]">
          {line.group ? <PositionTag label={line.group.label} position={line.group.position} /> : null}
          <span className="min-w-0">{line.name}</span>
        </p>
        {line.support ? <p className="text-sm text-gray">{line.support}</p> : null}
        {line.cue ? <p className="text-sm text-gray [overflow-wrap:anywhere]">{line.cue}</p> : null}
      </div>
      {line.amount || line.detail ? (
        <div className="flex min-w-0 max-w-40 flex-col items-end gap-0.5 text-right sm:max-w-56">
          {line.amount ? <p className="font-display text-figure font-bold tracking-tight tabular-nums text-ink">{line.amount}</p> : null}
          {line.detail ? <p className={`text-sm [overflow-wrap:anywhere] ${line.amount ? "text-gray" : "text-base text-ink"}`}>{line.detail}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

// One simple icon per kind of note, always hidden from assistive technology: the word above the text says the same thing
const NOTE_PATHS: Record<NoteKind, string> = {
  // Lines of text
  text: "M4 6.5h12M4 10h12M4 13.5h8",
  // A wave
  mobility: "M3 10c2-4 4-4 7 0s5 4 7 0",
  // A path with a flag at its end
  run: "M4 16V4M4 5h10l-2 3 2 3H4",
};

function Note({ line }: { line: Extract<SessionLineModel, { kind: "note" }> }) {
  const t = useTranslations("Programs.session");
  return (
    <div className="my-1 flex items-start gap-3 rounded-2xl bg-tint p-4">
      <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface text-navy">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">
          <path d={NOTE_PATHS[line.note]} />
        </svg>
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-sm font-semibold uppercase tracking-[0.1em] text-navy">{t(`note.${line.note}`)}</p>
        {line.name && line.text ? (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-row font-semibold text-ink [overflow-wrap:anywhere]">
            {line.group ? <PositionTag label={line.group.label} position={line.group.position} /> : null}
            <span className="min-w-0">{line.name}</span>
          </p>
        ) : line.group ? (
          <p>
            <PositionTag label={line.group.label} position={line.group.position} />
          </p>
        ) : null}
        <p className="text-base text-ink [overflow-wrap:anywhere]">{line.text || line.name}</p>
      </div>
    </div>
  );
}
