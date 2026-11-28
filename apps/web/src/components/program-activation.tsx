"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef } from "react";
import { activateProgramAction, finishProgramAction, type ActivationState } from "@/app/actions/programs";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormMessage, helpClass, inputClass, labelClass } from "@/components/ui/field";
import { formatDay } from "@/lib/format";
import type { ProgramStatusValue } from "@/components/program-status";

type Props = {
  programId: string;
  status: ProgramStatusValue;
  /** The start date the program has, or null */
  startsOn: string | null;
  /** Today in the time zone of the person, the default of the date field */
  today: string;
  /** The first and the last day the database accepts for this program, the same window as activate_program */
  min: string;
  max: string;
  /** The name of the other program that is active, which activating this one finishes, or null */
  otherActiveName: string | null;
};

/**
 * Activate a program with a start date, and finish it. Both forms are sent from a handler once React hydrates (a native
 * submit would be a GET with the program in the address) and the buttons stay disabled until then. The rule that a person has
 * one active program lives in the database: activating this one finishes the other, and the line below says so first.
 */
export function ProgramActivation({ programId, status, startsOn, today, min, max, otherActiveName }: Props) {
  const t = useTranslations("Programs.activation");
  const locale = useLocale();
  const titleId = useId();
  const activateStatusId = useId();
  const finishStatusId = useId();
  const [activateState, activate, activating] = useActionState<ActivationState, FormData>(activateProgramAction, {});
  const [finishState, finish, finishing] = useActionState<ActivationState, FormData>(finishProgramAction, {});
  const activateGuard = useGuardedSubmit(activate);
  const finishGuard = useGuardedSubmit(finish);
  const finishDetails = useRef<HTMLDetailsElement>(null);
  const finishSaved = finishState.saved === true;
  // The confirmation closes once the program is finished, so it does not stay open over the new state
  useEffect(() => {
    if (finishSaved && finishDetails.current) finishDetails.current.open = false;
  }, [finishSaved]);

  // A finished routine has nothing to activate or finish: the page shows no panel for it, and this never offers a form
  if (status === "finished") return null;

  const isActive = status === "active";
  const startsInFuture = startsOn !== null && startsOn > today;

  const dateForm = (
    <form method="post" onSubmit={activateGuard.onSubmit} className="flex flex-col gap-4" noValidate aria-labelledby={titleId}>
      <input type="hidden" name="programId" value={programId} />
      <label className="flex flex-col gap-2">
        <span className={labelClass}>{t("dateLabel")}</span>
        <input
          type="date"
          name="startsOn"
          autoComplete="off"
          required
          defaultValue={startsOn !== null && startsOn >= min && startsOn <= max ? startsOn : today}
          min={min}
          max={max}
          aria-describedby={isActive ? `${activateStatusId}-help ${activateStatusId}-keep` : `${activateStatusId}-help`}
          aria-invalid={activateState.error ? true : undefined}
          className={inputClass}
        />
      </label>
      <p id={`${activateStatusId}-help`} className={helpClass}>
        {t("dateHelp", { min: formatDay(min, locale), max: formatDay(max, locale) })}
      </p>
      {isActive ? (
        <p id={`${activateStatusId}-keep`} className={helpClass}>
          {t("changeStartHelp")}
        </p>
      ) : null}
      {!isActive && otherActiveName ? (
        <p role="note" className="rounded-2xl border-2 border-dashed border-royal px-4 py-3 text-base font-semibold text-ink">
          {t("replaces", { name: otherActiveName })}
        </p>
      ) : null}
      <div id={activateStatusId} className="min-h-6">
        {activateState.error ? (
          <FormMessage tone="error" size="base" role="alert">
            {t(`errors.${activateState.error}`)}
          </FormMessage>
        ) : null}
      </div>
      <Button type="submit" variant={isActive ? "secondary" : "primary"} disabled={activating || !activateGuard.ready} aria-describedby={activateStatusId} className="self-start max-sm:w-full">
        {isActive ? t("saveDate") : otherActiveName ? t("activateReplacing", { name: otherActiveName }) : t("activate")}
      </Button>
    </form>
  );

  return (
    <Card level="secondary" as="section">
      <h2 id={titleId} className="text-card font-semibold text-ink">
        {isActive ? t("startTitle") : t("title")}
      </h2>
      {isActive && startsOn ? <p className="text-base text-ink">{startsInFuture ? t("startsOn", { date: formatDay(startsOn, locale) }) : t("startedOn", { date: formatDay(startsOn, locale) })}</p> : null}
      {isActive ? null : <p className="max-w-prose text-base text-gray">{t("intro")}</p>}
      {/* The confirmation lives here and not in the date form: once the routine is active that form sits inside a closed
          details element, and nobody would get it. The region is in the page and in the accessibility tree from the first
          render, so the text that appears in it is announced. It is not display none while empty, some screen readers do not
          register a live region that appears already filled. sr-only takes no space while it is empty */}
      <div role="status" aria-live="polite" className="empty:sr-only">
        {activateState.saved && !activateState.error ? (
          <FormMessage tone="success" size="base">
            {t("activated")}
          </FormMessage>
        ) : null}
      </div>

      {isActive ? (
        <details className="group border-t border-gray/25 pt-2">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-royal underline">{t("changeStart")}</summary>
          <div className="mt-3">{dateForm}</div>
        </details>
      ) : (
        dateForm
      )}

      {isActive ? (
        <details ref={finishDetails} className="border-t border-gray/25 pt-2">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-royal underline">{t("finish")}</summary>
          <form method="post" onSubmit={finishGuard.onSubmit} className="mt-3 flex flex-col gap-4" noValidate>
            <input type="hidden" name="programId" value={programId} />
            <p className="text-base text-ink">{t("finishWarning")}</p>
            <div id={finishStatusId} className="min-h-6">
              {finishState.error ? (
                <FormMessage tone="error" size="base" role="alert">
                  {t(`errors.${finishState.error}`)}
                </FormMessage>
              ) : null}
              {finishSaved && !finishState.error ? (
                <FormMessage tone="success" size="base" role="status">
                  {t("finishedDone")}
                </FormMessage>
              ) : null}
            </div>
            <Button type="submit" variant="secondary" disabled={finishing || !finishGuard.ready} aria-describedby={finishStatusId} className="self-start max-sm:w-full">
              {t("finishConfirm")}
            </Button>
          </form>
        </details>
      ) : null}
    </Card>
  );
}
