"use client";

import { arrangeGroups, PROGRAM_IMPORT_MAX_BYTES, ROUTINE_FORMAT_EXAMPLE_MARKDOWN, stripUnsafeCharacters, type UnknownExercise, type Decisions, type ImportIssue, type PlannedExercise, type PlannedWorkout, type PreviewWarning, type WeightUnit } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type Ref } from "react";
import { importProgramAction, type ImportState } from "@/app/actions/program-import";
import { GroupCard, PositionTag } from "@/components/group-card";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, helpClass, selectClass, textareaClass, inputClass } from "@/components/ui/field";
import { AlertIcon, InfoIcon } from "@/components/ui/icons";
import { Panel, panelTitleClass } from "@/components/ui/panel";
import { weekdayName } from "@/lib/format";
import { analyzeImport, previewLineRow, type Analysis } from "@/lib/import-analysis";
import { catalogName, type CatalogEntry } from "@/lib/import-catalog";
import { equipmentText, prescriptionParts, prescriptionText } from "@/lib/prescription";

// Import a routine from a file: pick or paste it, see what will be created, answer for the exercises that are not in the
// library and save it as a draft (issue 140, ADR 0016). The text is read here, in the browser, and is only sent to the server
// when the person confirms. Every piece of the file is shown as plain text through React, which escapes it.

type Props = {
  /** The library the person can see */
  catalog: CatalogEntry[];
  /** The current 1RM in kilograms by library exercise id */
  maxKgByExercise: Record<string, number>;
  unit: WeightUnit | null;
  /** False when the library read stopped at its limit: then an exercise that exists could look new, so the import is blocked */
  catalogComplete?: boolean;
};

const MAX_KB = Math.floor(PROGRAM_IMPORT_MAX_BYTES / 1000);
const SHOWN_NAMES = 8;
/** Unknown exercises listed at a time */
const UNKNOWN_PAGE = 20;

export function ProgramImport({ catalog, maxKgByExercise, unit, catalogComplete = true }: Props) {
  const t = useTranslations("Programs.import");
  const locale = useLocale();
  const [text, setText] = useState("");
  const [checked, setChecked] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "error" | "success"; message: string } | null>(null);
  const [decisions, setDecisions] = useState<Decisions>({});
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const noticeId = useId();

  const withOneRepMax = useMemo(() => new Set(Object.keys(maxKgByExercise)), [maxKgByExercise]);
  const analysis = useMemo(
    () => (checked === null ? null : analyzeImport(checked, locale === "en" ? "en" : "es", catalog, decisions, withOneRepMax)),
    [checked, locale, catalog, decisions, withOneRepMax],
  );

  // After a check the person lands on the result, with the heading focused so a screen reader says what happened
  useEffect(() => {
    if (checked !== null) resultHeading.current?.focus();
  }, [checked]);

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    // The size is checked before the file is read, so a huge file never reaches memory
    if (file.size > PROGRAM_IMPORT_MAX_BYTES) {
      setNotice({ tone: "error", message: t("fileTooLarge", { max: MAX_KB }) });
      return;
    }
    try {
      setText(await file.text());
      setChecked(null);
      setNotice({ tone: "success", message: t("fileLoaded", { name: stripUnsafeCharacters(file.name).slice(0, 80) }) });
    } catch {
      setNotice({ tone: "error", message: t("fileReadError") });
    }
  }

  function check() {
    if (text.trim() === "") {
      setNotice({ tone: "error", message: t("checkEmpty") });
      return;
    }
    setNotice(null);
    setChecked(text);
  }

  return (
    <div className="flex flex-col gap-6">
      <Panel aria-labelledby="import-file-title">
        <h2 id="import-file-title" className={panelTitleClass}>
          {t("fileTitle")}
        </h2>
        <Field label={t("fileLabel")} help={t("fileHelp", { max: MAX_KB })} {...(notice ? { describedBy: noticeId } : {})}>
          {(control) => <input {...control} type="file" accept=".json,.md,.markdown,application/json,text/markdown,text/plain" autoComplete="off" onChange={onFile} className={inputClass} />}
        </Field>
        <Field label={t("pasteLabel")} help={t("pasteHelp")}>
          {(control) => (
            <textarea
              {...control}
              rows={10}
              value={text}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setText(event.target.value)}
              className={`${textareaClass} font-mono text-sm`}
            />
          )}
        </Field>
        <div id={noticeId} aria-live="polite">
          {notice ? <FormMessage tone={notice.tone}>{notice.message}</FormMessage> : null}
        </div>
        {catalogComplete ? null : <FormMessage tone="error" role="alert">{t("catalogTooLarge")}</FormMessage>}
        <div>
          <Button onClick={check} disabled={!catalogComplete}>
            {t("check")}
          </Button>
        </div>
      </Panel>

      {analysis === null ? null : analysis.ok ? (
        <ImportPreview
          analysis={analysis}
          text={checked ?? ""}
          catalog={catalog}
          maxKgByExercise={maxKgByExercise}
          unit={unit}
          decisions={decisions}
          onDecisions={setDecisions}
          headingRef={resultHeading}
        />
      ) : (
        <ImportErrors errors={analysis.errors} truncated={analysis.truncated} headingRef={resultHeading} />
      )}

      <PromptPanel />
    </div>
  );
}

export function ImportErrors({ errors, truncated, headingRef }: { errors: ImportIssue[]; truncated: number; headingRef?: Ref<HTMLHeadingElement> }) {
  const t = useTranslations("Programs.import");
  return (
    <Panel aria-labelledby="import-errors-title">
      <h2 id="import-errors-title" ref={headingRef} tabIndex={-1} className={panelTitleClass}>
        {t("errorsTitle")}
      </h2>
      <p className={helpClass}>{t("errorsIntro")}</p>
      <FormMessage tone="error" role="alert">
        {t("errorCount", { count: errors.length + truncated })}
      </FormMessage>
      <ol className="flex flex-col gap-3">
        {errors.map((issue, index) => (
          <li key={`${issue.path}-${index}`} className="rounded-2xl border border-gray/25 bg-surface p-4">
            <p className="text-sm font-semibold text-danger">{issue.line === null ? t("noLine") : t("lineLabel", { line: issue.line })}</p>
            <p className="mt-1 break-words font-mono text-sm text-gray">{issue.path}</p>
            <p className="mt-1 break-words text-base text-ink">{issue.message}</p>
          </li>
        ))}
      </ol>
      {truncated > 0 ? <p className={helpClass}>{t("moreErrors", { count: truncated })}</p> : null}
    </Panel>
  );
}

type Ok = Extract<Analysis, { ok: true }>;

function WarningLine({ warning }: { warning: PreviewWarning }) {
  const t = useTranslations("Programs.import.warnings");
  const names = (list: string[]) => (list.length > SHOWN_NAMES ? `${list.slice(0, SHOWN_NAMES).join(", ")} +${list.length - SHOWN_NAMES}` : list.join(", "));
  switch (warning.code) {
    case "missing_one_rep_max":
      return t("missing_one_rep_max", { names: names(warning.names) });
    case "text_only_lines":
      return t("text_only_lines", { count: warning.count });
    case "new_exercises":
      return t("new_exercises", { count: warning.count });
    case "percent_above_max":
      return t("percent_above_max", { percent: warning.percent });
    case "empty_weeks":
      return t("empty_weeks", { weeks: warning.weeks.join(", ") });
  }
}

export function ImportPreview({
  analysis,
  text,
  catalog,
  maxKgByExercise,
  unit,
  decisions,
  onDecisions,
  headingRef,
}: {
  analysis: Ok;
  text: string;
  catalog: CatalogEntry[];
  maxKgByExercise: Record<string, number>;
  unit: WeightUnit | null;
  decisions: Decisions;
  onDecisions: (next: Decisions) => void;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const t = useTranslations("Programs.import");
  const tp = useTranslations("Programs");
  const locale = useLocale();
  const [week, setWeek] = useState(1);
  // The list of unknown exercises is paged and the whole library is only put in a select when the person asks for it,
  // so a long file does not render hundreds of options in every select
  const [visible, setVisible] = useState(UNKNOWN_PAGE);
  const [browse, setBrowse] = useState<ReadonlySet<string>>(new Set());
  const { preview, plan, unknown, resolution } = analysis;
  const byId = useMemo(() => new Map(catalog.map((entry) => [entry.id, entry])), [catalog]);
  const unknownLabel = useMemo(() => new Map(unknown.map((entry) => [entry.key, entry.label])), [unknown]);

  const nameOf = (key: string) => {
    const id = resolution.ids.get(key);
    const entry = id === undefined ? undefined : byId.get(id);
    return entry ? catalogName(entry, locale) : (unknownLabel.get(key) ?? key);
  };
  const selected = plan.weeks[Math.min(week, plan.weeks.length) - 1];
  const left = resolution.unresolved.length;

  return (
    <>
      <Panel aria-labelledby="import-preview-title">
        <h2 id="import-preview-title" ref={headingRef} tabIndex={-1} className={panelTitleClass}>
          {t("previewTitle")}
        </h2>
        <div className="flex flex-col gap-1">
          <p className="break-words text-xl font-semibold text-ink">{preview.name}</p>
          {preview.goal ? <p className="break-words text-base text-gray">{t("goal", { goal: preview.goal })}</p> : null}
          <p className="text-base text-ink">{t("summary", { weeks: preview.weeks, sessions: preview.totals.sessions, lines: preview.totals.lines })}</p>
        </div>
        <p className="rounded-2xl bg-tint p-4 text-base text-ink">
          <InfoIcon className="mr-2 inline" />
          {t("draftNote")}
        </p>
        {preview.phases.length > 0 ? (
          <div>
            <h3 className="text-base font-semibold text-ink">{t("phasesTitle")}</h3>
            <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray">
              {preview.phases.map((phase, index) => (
                <li key={`${phase.name}-${index}`} className="break-words">
                  {phase.name}: {t("weekRange", { first: phase.firstWeek, last: phase.lastWeek })}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {preview.warnings.length > 0 ? (
          <div>
            <h3 className="text-base font-semibold text-ink">{t("warningsTitle")}</h3>
            <ul className="mt-2 flex flex-col gap-2">
              {preview.warnings.map((warning) => (
                <li key={warning.code} className="flex items-start gap-2 text-base text-ink">
                  <AlertIcon className="mt-1 shrink-0 text-danger" />
                  <span className="break-words">
                    <WarningLine warning={warning} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Panel>

      {unknown.length > 0 ? (
        <Panel aria-labelledby="import-unknown-title">
          <h2 id="import-unknown-title" className={panelTitleClass}>
            {t("unknownTitle")}
          </h2>
          <p className={helpClass}>{t("unknownIntro")}</p>
          <div>
            <Button
              variant="secondary"
              onClick={() => onDecisions({ ...decisions, ...Object.fromEntries(unknown.filter((entry) => !(Object.hasOwn(decisions, entry.key))).map((entry) => [entry.key, { action: "create" as const }])) })}>
              {t("createAll")}
            </Button>
          </div>
          <ul className="flex flex-col gap-4">
            {unknown.slice(0, visible).map((entry) => (
              <li key={entry.key} className="rounded-2xl border border-gray/25 bg-surface p-4">
                <p className="break-words text-base font-semibold text-ink">{entry.label}</p>
                <p className={helpClass}>{t("unknownLines", { count: entry.lines })}</p>
                <Field label={t("unknownChoose", { name: entry.label })} className="mt-3">
                  {(control) => (
                    <select
                      {...control}
                      className={selectClass}
                      value={decisionValue(decisions[entry.key])}
                      onChange={(event) => {
                        const next = { ...decisions };
                        const value = event.target.value;
                        if (value === "") delete next[entry.key];
                        else if (value === "create") next[entry.key] = { action: "create" };
                        else next[entry.key] = { action: "use", exerciseId: value };
                        onDecisions(next);
                      }}>
                      <option value="">{t("unknownPlaceholder")}</option>
                      <option value="create">{t("unknownCreate")}</option>
                      {entry.suggestions.length > 0 ? (
                        <optgroup label={t("unknownSuggested")}>
                          {entry.suggestions.map((suggestion) => (
                            <option key={suggestion.id} value={suggestion.id}>
                              {catalogLabel(byId.get(suggestion.id), suggestion.name, locale)}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                      {browse.has(entry.key) ? (
                        <optgroup label={t("unknownLibrary")}>
                          {catalog
                            .filter((option) => !entry.suggestions.some((suggestion) => suggestion.id === option.id))
                            .sort((a, b) => catalogName(a, locale).localeCompare(catalogName(b, locale), locale))
                            .map((option) => (
                              <option key={option.id} value={option.id}>
                                {catalogName(option, locale)}
                              </option>
                            ))}
                        </optgroup>
                      ) : (
                        chosenOutside(entry, decisions, byId, locale)
                      )}
                    </select>
                  )}
                </Field>
                <div className="mt-2">
                  <Button
                    variant="secondary"
                    aria-label={t(browse.has(entry.key) ? "unknownBrowseCloseNamed" : "unknownBrowseNamed", { name: entry.label })}
                    onClick={() =>
                      setBrowse((current) => {
                        const next = new Set(current);
                        if (!next.delete(entry.key)) next.add(entry.key);
                        return next;
                      })
                    }>
                    {t(browse.has(entry.key) ? "unknownBrowseClose" : "unknownBrowse")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <p className={helpClass} aria-live="polite">
            {t("unknownShowing", { shown: Math.min(visible, unknown.length), total: unknown.length })}
          </p>
          {visible < unknown.length ? (
            <div>
              <Button variant="secondary" onClick={() => setVisible((current) => current + UNKNOWN_PAGE)}>
                {t("unknownMore", { count: Math.min(UNKNOWN_PAGE, unknown.length - visible) })}
              </Button>
            </div>
          ) : null}
        </Panel>
      ) : null}

      <Panel aria-labelledby="import-week-title">
        <h2 id="import-week-title" className={panelTitleClass}>
          {t("weekTitle")}
        </h2>
        <Field label={t("weekPick")}>
          {(control) => (
            <select {...control} className={selectClass} value={week} onChange={(event) => setWeek(Number(event.target.value))}>
              {plan.weeks.map((entry) => (
                <option key={entry.weekNumber} value={entry.weekNumber}>
                  {entry.label ? t("weekOption", { number: entry.weekNumber, label: entry.label }) : tp("week", { number: entry.weekNumber })}
                </option>
              ))}
            </select>
          )}
        </Field>
        {selected ? (
          <div className="flex flex-col gap-4">
            {selected.notes ? <p className="break-words text-base text-ink">{selected.notes}</p> : null}
            <p className="text-sm text-gray">
              {[selected.coreLevel != null ? t("weekCore", { level: selected.coreLevel }) : null, selected.runKm != null ? t("weekRun", { km: selected.runKm }) : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {selected.workouts.length === 0 ? <p className="text-base text-gray">{t("noSessions")}</p> : null}
            {[...selected.workouts]
              .sort((a, b) => a.weekday - b.weekday)
              .map((workout) => (
                <SessionCard key={workout.weekday} workout={workout} nameOf={nameOf} loadOf={(id) => byId.get(id)?.load} maxKgByExercise={maxKgByExercise} resolutionIds={resolution.ids} unit={unit} />
              ))}
          </div>
        ) : null}
      </Panel>

      <ImportConfirm text={text} decisions={decisions} left={left} />
    </>
  );
}

/** The exercise the person chose, when it is not one of the suggestions and the whole library is closed, so the select still shows it */
function chosenOutside(entry: UnknownExercise, decisions: Decisions, byId: ReadonlyMap<string, CatalogEntry>, locale: string) {
  const decision = Object.hasOwn(decisions, entry.key) ? decisions[entry.key] : undefined;
  if (decision?.action !== "use" || entry.suggestions.some((suggestion) => suggestion.id === decision.exerciseId)) return null;
  const chosen = byId.get(decision.exerciseId);
  return chosen ? <option value={chosen.id}>{catalogName(chosen, locale)}</option> : null;
}

const decisionValue =(decision: Decisions[string] | undefined) => (decision === undefined ? "" : decision.action === "create" ? "create" : decision.exerciseId);
const catalogLabel = (entry: CatalogEntry | undefined, fallback: string, locale: string) => (entry ? catalogName(entry, locale) : fallback);

function SessionCard({
  workout,
  nameOf,
  loadOf,
  maxKgByExercise,
  resolutionIds,
  unit,
}: {
  workout: PlannedWorkout;
  nameOf: (key: string) => string;
  /** How a library exercise is loaded. An exercise that will be created is not in the library yet */
  loadOf: (exerciseId: string) => CatalogEntry["load"];
  maxKgByExercise: Record<string, number>;
  resolutionIds: ReadonlyMap<string, string>;
  unit: WeightUnit | null;
}) {
  const t = useTranslations("Programs.import");
  const tp = useTranslations("Programs");
  const tf = useTranslations("Exercises.form");
  const locale = useLocale();
  return (
    <article className="rounded-2xl border border-gray/25 bg-surface p-4">
      <h3 className="break-words text-lg font-bold text-ink">
        {weekdayName(workout.weekday, locale)}: {workout.title}
      </h3>
      {workout.sections.map((section) => (
        <div key={section.position} className="mt-3">
          <h4 className="break-words text-base font-semibold text-ink">
            {section.durationMinutes !== null ? t("sessionBlock", { label: section.label, minutes: section.durationMinutes }) : section.label}
          </h4>
          <ul className="mt-1 flex flex-col gap-2">
            {arrangeGroups(section.exercises, (line) => line.group ?? null).map((entry) => {
              // A group of exercises done back to back (issue 146): the frame with its rounds and rest, and its exercises numbered inside it
              const renderLine = (line: PlannedExercise) => {
                const row = previewLineRow(line, line.slug);
                const id = resolutionIds.get(line.slug);
                const maxKg = id === undefined ? null : (maxKgByExercise[id] ?? null);
                // Without a unit there is no load and no bar weight, only what does not depend on it: sets, reps, the text and the rest
                const exercise = id === undefined ? undefined : loadOf(id);
                const parts = prescriptionParts(row, exercise, null, "kg", tp);
                const prescription = unit === null ? [parts.amount, row.prescription_text, row.unit_text, parts.rest].filter(Boolean).join(" · ") : prescriptionText(row, exercise, maxKg, unit, tp);
                const equipment = unit === null ? (row.equipment ?? "") : equipmentText(row, unit, tp);
                return (
                  <li key={line.position} className="break-words text-base text-ink">
                    {line.group ? <PositionTag label={line.group.label} position={line.group.position} /> : null}
                    {line.group ? " " : null}
                    <span className="font-semibold">{nameOf(line.slug)}</span>
                    {prescription ? <span className="text-gray"> · {prescription}</span> : null}
                    {equipment ? <span className="block text-sm text-gray">{equipment}</span> : null}
                    {line.fromDefault?.measure ? <span className="block text-sm text-gray">{t("fromDefaultMeasure", { measure: tf(`measure.${row.measure}`) })}</span> : null}
                    {line.fromDefault?.loadRule ? <span className="block text-sm text-gray">{t("fromDefaultRule", { rule: tf(`loadRule.${row.load_rule}`) })}</span> : null}
                    {line.notes ? <span className="block text-sm text-gray">{line.notes}</span> : null}
                  </li>
                );
              };
              if (entry.kind === "line") return renderLine(entry.item);
              return (
                <li key={`group-${entry.items[0]!.position}`}>
                  <GroupCard group={entry}>
                    <ul className="flex flex-col gap-2 rounded-2xl bg-surface p-3">{entry.items.map(renderLine)}</ul>
                  </GroupCard>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </article>
  );
}

export function ImportConfirm({ text, decisions, left }: { text: string; decisions: Decisions; left: number }) {
  const t = useTranslations("Programs.import");
  const [state, formAction, pending] = useActionState<ImportState, FormData>(importProgramAction, {});
  const guard = useGuardedSubmit(formAction);
  const statusId = useId();
  const blocked = left > 0;
  return (
    <Panel aria-labelledby="import-confirm-title">
      <h2 id="import-confirm-title" className={panelTitleClass}>
        {t("confirmTitle")}
      </h2>
      <p className={helpClass}>{t("confirmHelp")}</p>
      <form method="post" onSubmit={guard.onSubmit} className="flex flex-col gap-3" noValidate aria-labelledby="import-confirm-title">
        <input type="hidden" name="file" value={text} />
        <input type="hidden" name="decisions" value={JSON.stringify(decisions)} />
        <div id={statusId} aria-live="polite" className="min-h-5">
          {blocked ? (
            <FormMessage tone="error">
              {t("confirmBlocked")}. {t("unknownLeft", { count: left })}
            </FormMessage>
          ) : null}
          {state.error ? (
            <FormMessage tone="error" role="alert">
              {t(`errors.${state.error}`)}
            </FormMessage>
          ) : null}
        </div>
        <div>
          <Button type="submit" disabled={!guard.ready || pending || blocked} aria-describedby={statusId}>
            {pending ? t("confirming") : t("confirm")}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

/** The text a person can give to Claude (or another assistant) so the answer has the format of the app */
export function PromptPanel() {
  const t = useTranslations("Programs.import.prompt");
  const [copy, setCopy] = useState<"idle" | "done" | "failed">("idle");
  const prompt = [t("head"), t("rules"), t("exampleLead"), ROUTINE_FORMAT_EXAMPLE_MARKDOWN, t("tail")].join("\n\n");

  async function copyText() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopy("done");
    } catch {
      setCopy("failed");
    }
  }

  return (
    <Panel aria-labelledby="import-prompt-title">
      <h2 id="import-prompt-title" className={panelTitleClass}>
        {t("title")}
      </h2>
      <p className={helpClass}>{t("intro")}</p>
      <Field label={t("textLabel")}>
        {(control) => <textarea {...control} readOnly rows={10} value={prompt} autoComplete="off" spellCheck={false} className={`${textareaClass} font-mono text-sm`} />}
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={copyText}>
          {t("copy")}
        </Button>
        <span aria-live="polite" className="text-sm text-gray">
          {copy === "done" ? t("copied") : copy === "failed" ? t("copyFailed") : ""}
        </span>
      </div>
    </Panel>
  );
}
