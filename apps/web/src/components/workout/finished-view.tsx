import { arrangeGroups } from "@gym/shared";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { GroupCard, PositionTag } from "@/components/group-card";
import { BackLink } from "@/components/ui/back-link";
import { BlockError } from "@/components/ui/block-error";
import { Card } from "@/components/ui/card";
import { InfoIcon } from "@/components/ui/icons";
import { Section } from "@/components/ui/section";
import { StatusChip } from "@/components/ui/status-chip";
import type { BlockView, ExerciseItem, FinishedView, NoteItem, PrescribedView, SummaryView } from "@/lib/finished-workout";

// The finished workout (issue 152, proposal F): read only, no button at all. Prescribed (left, a thin line box with gray text) and Performed
// (right, a light blue box with a tick) are read apart, side by side from 768 px and stacked below. No body weight, no sums of kilograms, no
// comparison with another workout, no record, no points, no colour of good or bad.

const label = "text-sm font-semibold uppercase tracking-[0.1em]";

function SummaryCell({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className={`${label} text-gray`}>{name}</dt>
      <dd className="flex min-w-0 flex-col gap-0.5">{children}</dd>
    </div>
  );
}

const figure = "font-display text-card font-bold tracking-tight tabular-nums text-ink [overflow-wrap:anywhere]";

function Summary({ summary, regionLabel }: { summary: SummaryView; regionLabel: string }) {
  const t = useTranslations("Finished.summary");
  const series = summary.series;
  const routine = summary.routine;
  return (
    <Card level="secondary" as="section" className="gap-0">
      <h2 className="sr-only">{regionLabel}</h2>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-4">
        <SummaryCell name={t("date")}>
          <span className={figure}>{summary.dayShort}</span>
          <span className="text-sm text-gray">{summary.year}</span>
        </SummaryCell>
        <SummaryCell name={t("duration")}>
          {summary.minutes === null ? (
            <span className={figure}>{t("noDuration")}</span>
          ) : (
            <>
              <span className={figure}>{t("minutes", { minutes: summary.minutes })}</span>
              {summary.times ? <span className="text-sm text-gray">{t("timeRange", summary.times)}</span> : null}
            </>
          )}
        </SummaryCell>
        <SummaryCell name={t("sets")}>
          {series.kind === "of" ? (
            <>
              <span className={figure}>{t("setsOf", { done: series.done, total: series.total })}</span>
              <span className="text-sm text-gray">{t("setsOfHint")}</span>
            </>
          ) : series.kind === "count" ? (
            <>
              <span className={figure}>{t("setsCount", { count: series.count })}</span>
              <span className="text-sm text-gray">{t("setsCountHint", { count: series.count })}</span>
            </>
          ) : (
            <>
              <span className={figure}>{t("noSets")}</span>
              <span className="text-sm text-gray">{series.notes > 0 ? t("noSetsNotes") : t("noSetsHint")}</span>
            </>
          )}
        </SummaryCell>
        <SummaryCell name={t("routine")}>
          {routine.kind === "routine" ? (
            <>
              <span className={figure}>{routine.name}</span>
              <span className="text-sm text-gray">{routine.weeks === null ? t("week", { week: routine.week }) : t("weekOf", { week: routine.week, weeks: routine.weeks })}</span>
            </>
          ) : (
            <span className={figure}>{t(routine.kind === "none" ? "noRoutine" : routine.kind === "removed" ? "removedRoutine" : "unavailable")}</span>
          )}
        </SummaryCell>
      </dl>
    </Card>
  );
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex items-start gap-3 rounded-3xl bg-tint p-4 text-ink sm:p-5">
      <InfoIcon className="mt-0.5 text-navy" />
      <p className="text-base">
        <span className="font-semibold">{title}</span> {text}
      </p>
    </div>
  );
}

// A simple icon per kind of free text line, hidden from assistive technology: the word of the box says the same thing
const NOTE_PATHS = { text: "M4 6.5h12M4 10h12M4 13.5h8", mobility: "M3 10c2-4 4-4 7 0s5 4 7 0", run: "M4 16V4M4 5h10l-2 3 2 3H4" } as const;

function Note({ item }: { item: NoteItem }) {
  const t = useTranslations("Finished.prescribed");
  const word = item.note === "mobility" ? t("labelMobility") : item.note === "run" ? t("labelRun") : t("labelText");
  return (
    <div className="my-1 flex items-start gap-3 rounded-2xl border border-gray/40 bg-surface p-4">
      <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-tint text-navy">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">
          <path d={NOTE_PATHS[item.note]} />
        </svg>
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <p className={`flex flex-wrap items-center gap-2 ${label} text-gray`}>
          {item.group ? <PositionTag label={item.group.label} position={item.group.position} /> : null}
          {word}
        </p>
        {item.name ? <p className="text-row font-semibold text-ink [overflow-wrap:anywhere]">{item.name}</p> : null}
        <p className="text-base text-ink [overflow-wrap:anywhere]">{item.text}</p>
        <p className="text-sm text-gray">{item.performed ? t("noteHintSets") : t("noteHint")}</p>
        {item.performed ? <PerformedBox performed={item.performed} /> : null}
      </div>
    </div>
  );
}

function PrescribedBox({ prescribed, legacy }: { prescribed: PrescribedView; legacy: boolean }) {
  const t = useTranslations("Finished.prescribed");
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-2xl border border-gray/40 bg-surface p-4">
      <p className={`flex items-center gap-2 ${label} text-gray`}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false" className="shrink-0">
          <path d="M3 4.5h10M3 8h10M3 11.5h6" />
        </svg>
        {prescribed.kind === "lift" && prescribed.source === "live" && legacy ? t("labelLive") : t("label")}
      </p>
      {prescribed.kind === "none" ? (
        <p className="text-base text-gray">
          {t("none")} {t(prescribed.reason === "free" ? "noneFree" : prescribed.reason === "added" ? "noneAdded" : "noLine")}
        </p>
      ) : (
        <>
          {prescribed.amount ? (
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-display text-figure font-bold tracking-tight tabular-nums text-ink">{prescribed.amount}</span>
              {prescribed.detail[0] ? <span className="text-base text-ink [overflow-wrap:anywhere]">{prescribed.detail[0]}</span> : null}
            </p>
          ) : prescribed.detail[0] ? (
            <p className="text-base text-ink [overflow-wrap:anywhere]">{prescribed.detail[0]}</p>
          ) : null}
          {prescribed.detail.slice(1).map((line) => (
            <p key={line} className="text-sm text-gray [overflow-wrap:anywhere]">
              {line}
            </p>
          ))}
          {prescribed.equipment ? <p className="text-sm text-gray [overflow-wrap:anywhere]">{t("equipment", { equipment: prescribed.equipment })}</p> : null}
          {prescribed.bar ? <p className="text-sm text-gray">{prescribed.bar}</p> : null}
          {prescribed.rest ? <p className="text-sm text-gray">{prescribed.rest}</p> : null}
        </>
      )}
    </div>
  );
}

function PerformedBox({ performed }: { performed: ExerciseItem["performed"] }) {
  const t = useTranslations("Finished.performed");
  const tn = useTranslations("Finished.loadNote");
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-2xl bg-tint p-4 text-ink">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className={`flex items-center gap-2 ${label} text-navy`}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="shrink-0">
            <path d="M3 8.5l3.2 3L13 4.5" />
          </svg>
          {t("label")}
        </p>
        <p className="text-sm text-ink">{performed.summary}</p>
      </div>
      {performed.sets.length > 0 ? (
        <ol className="flex flex-col">
          {performed.sets.map((set) => (
            <li key={set.id} className="flex items-baseline gap-3 border-b border-navy/20 py-1.5 last:border-b-0">
              <span className="w-6 shrink-0 text-sm text-ink tabular-nums">
                <span className="sr-only">{t("setNumber", { number: set.number })}: </span>
                <span aria-hidden="true">{set.number}</span>
              </span>
              <span className="min-w-0 flex-1 text-base text-ink [overflow-wrap:anywhere]">
                {set.value}
                {set.rpe ? <span className="ml-2 text-sm text-ink">{set.rpe}</span> : null}
              </span>
              {set.load ? (
                <span className="flex shrink-0 flex-col items-end">
                  <span className="text-base font-semibold tabular-nums text-ink">{set.load}</span>
                  {set.bar ? <span className="text-sm text-ink">{set.bar}</span> : null}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
      {performed.note ? <p className="text-sm text-ink">{tn(performed.note)}</p> : null}
    </div>
  );
}

function Exercise({ item, legacy }: { item: ExerciseItem; legacy: boolean }) {
  return (
    <div className="flex flex-col gap-3 px-3 py-4">
      <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-row font-semibold text-ink [overflow-wrap:anywhere]">
        {item.group ? <PositionTag label={item.group.label} position={item.group.position} /> : null}
        <span className="min-w-0">{item.name}</span>
      </h3>
      <div className="grid gap-3 md:grid-cols-2">
        <PrescribedBox prescribed={item.prescribed} legacy={legacy} />
        <PerformedBox performed={item.performed} />
      </div>
    </div>
  );
}

function BlockCard({ block, legacy }: { block: BlockView; legacy: boolean }) {
  const t = useTranslations("Finished.blocks");
  const counts = [block.exercises > 0 ? t("exercises", { count: block.exercises }) : null, block.notes > 0 ? t("notes", { count: block.notes }) : null].filter((part): part is string => part !== null).join(", ");
  return (
    <li>
      <section aria-labelledby={`block-${block.id}`} className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id={`block-${block.id}`} className="flex min-w-0 items-center gap-3 text-section font-semibold tracking-tight text-ink">
            <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-navy font-display text-base font-bold text-surface">
              {block.number}
            </span>
            <span className="sr-only">{t("number", { number: block.number })} </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{block.label}</span>
          </h2>
          <p className="shrink-0 text-right text-sm text-gray">{counts}</p>
        </div>
        <Card level="secondary" className="gap-0 p-2 sm:p-2">
          <ul className="flex flex-col">
            {arrangeGroups(block.items, (item) => item.group ?? null).map((entry) =>
              entry.kind === "line" ? (
                <li key={entry.item.id} className="border-b border-gray/25 last:border-b-0">
                  {entry.item.kind === "lift" ? <Exercise item={entry.item} legacy={legacy} /> : <Note item={entry.item} />}
                </li>
              ) : (
                <li key={entry.items[0]!.id} className="border-b border-gray/25 last:border-b-0">
                  <GroupCard group={entry}>
                    <ul className="flex flex-col rounded-2xl bg-surface">
                      {entry.items.map((item) => (
                        <li key={item.id} className="border-b border-gray/25 last:border-b-0">
                          {item.kind === "lift" ? <Exercise item={item} legacy={legacy} /> : <Note item={item} />}
                        </li>
                      ))}
                    </ul>
                  </GroupCard>
                </li>
              ),
            )}
          </ul>
        </Card>
      </section>
    </li>
  );
}

/** The whole detail of a finished workout. The page reads and builds the view, this only draws it */
export function FinishedWorkout({ view, intro, retryHref, alert = null }: { view: FinishedView; intro: string; retryHref: string; alert?: string | null }) {
  const t = useTranslations("Finished");
  return (
    <>
      <div className="flex flex-col gap-2">
        <BackLink href="/app/programs/history">{t("back")}</BackLink>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className="min-w-0 text-title font-bold tracking-tight text-ink [overflow-wrap:anywhere] sm:text-title-md lg:text-title-lg">{view.title}</h1>
            <StatusChip state="done">{t("chip")}</StatusChip>
          </div>
          <p className="max-w-prose text-base text-gray">{intro}</p>
          {alert ? (
            <p role="status" aria-live="polite" className="text-sm text-red-800">
              {alert}
            </p>
          ) : null}
        </div>
      </div>
      <Summary summary={view.summary} regionLabel={t("summary.label")} />
      {view.note ? (
        <Section id="day-note" title={t("note.title")}>
          <Card level="secondary" className="flex-row items-start gap-3">
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="mt-0.5 shrink-0 text-navy">
              <path d="M3 17l.9-3.6L13.5 3.8a1.6 1.6 0 0 1 2.3 0l.4.4a1.6 1.6 0 0 1 0 2.3L6.6 16.1z" />
            </svg>
            <p className="min-w-0 whitespace-pre-line text-base text-ink [overflow-wrap:anywhere]">{view.note}</p>
          </Card>
        </Section>
      ) : null}
      {view.legacy ? <Notice title={t("variant.legacyTitle")} text={t("variant.legacyText")} /> : null}
      {view.changed ? <Notice title={t("variant.changedTitle")} text={t("variant.changedText")} /> : null}
      {view.loadsHidden ? (
        <p className="flex items-start gap-2 text-base text-ink">
          <InfoIcon className="mt-0.5 text-navy" />
          {t("performed.loadsHidden")}
        </p>
      ) : null}
      {view.contextFailed ? <BlockError message={t("contextError.message")} retry={t("contextError.retry")} href={retryHref} /> : null}
      {view.blocks.length > 0 ? (
        <ol aria-label={t("blocks.label")} className="flex min-w-0 flex-col gap-7 sm:gap-8">
          {view.blocks.map((block) => (
            <BlockCard key={block.id} block={block} legacy={view.legacy} />
          ))}
        </ol>
      ) : null}
    </>
  );
}
