"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef } from "react";
import { activateProgramAction, finishProgramAction, type ActivationState } from "@/app/actions/programs";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatDay } from "@/lib/format";
import type { ProgramStatusValue } from "@/components/program-status";

type Props = {
  programId: string;
  status: ProgramStatusValue;
  /** The start date the program has, or null */
  startsOn: string | null;
  endsOn: string | null;
  /** Today in the time zone of the person, the default of the date field */
  today: string;
  /** The first and the last day the database accepts, the same window as activate_program */
  min: string;
  max: string;
  /** The name of the other program that is active, which activating this one finishes, or null */
  otherActiveName: string | null;
};

const field = "min-h-11 min-w-0 rounded-xl border-2 border-royal bg-surface px-3 py-2 text-base text-gray";

/**
 * Activate a program with a start date, and finish it. Both forms are sent from a handler once React hydrates (a native
 * submit would be a GET with the program in the address) and the buttons stay disabled until then. The rule that a person has
 * one active program lives in the database: activating this one finishes the other, and the line below says so first.
 */
export function ProgramActivation({ programId, status, startsOn, endsOn, today, min, max, otherActiveName }: Props) {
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

  if (status === "finished") {
    return (
      <Card as="section" className="gap-2">
        <h2 id={titleId} className="text-lg font-semibold">
          {t("finishedTitle")}
        </h2>
        <p className="text-sm">{endsOn ? t("finishedOn", { date: formatDay(endsOn, locale) }) : t("finishedNote")}</p>
      </Card>
    );
  }

  const isActive = status === "active";
  const startsInFuture = startsOn !== null && startsOn > today;

  return (
    <Card as="section">
      <h2 id={titleId} className="text-lg font-semibold">
        {isActive ? t("startTitle") : t("title")}
      </h2>
      {isActive && startsOn ? <p className="text-sm">{startsInFuture ? t("startsOn", { date: formatDay(startsOn, locale) }) : t("startedOn", { date: formatDay(startsOn, locale) })}</p> : null}
      <p className="text-sm">{t("intro")}</p>

      <form method="post" onSubmit={activateGuard.onSubmit} className="flex flex-col gap-3" noValidate aria-labelledby={titleId}>
        <input type="hidden" name="programId" value={programId} />
        <label className="flex flex-col gap-1 text-sm font-semibold">
          <span>{t("dateLabel")}</span>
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
            className={field}
          />
        </label>
        <p id={`${activateStatusId}-help`} className="text-xs">
          {t("dateHelp", { min: formatDay(min, locale), max: formatDay(max, locale) })}
        </p>
        {isActive ? (
          <p id={`${activateStatusId}-keep`} className="text-xs">
            {t("changeStartHelp")}
          </p>
        ) : null}
        {!isActive && otherActiveName ? (
          <p role="note" className="rounded-xl border-2 border-dashed border-royal px-3 py-2 text-sm font-semibold">
            {t("replaces", { name: otherActiveName })}
          </p>
        ) : null}
        <div id={activateStatusId} className="min-h-5 text-sm">
          {activateState.error ? (
            <p role="alert" className="text-red-800">
              {t(`errors.${activateState.error}`)}
            </p>
          ) : null}
          {activateState.saved && !activateState.error ? <p role="status">{t("activated")}</p> : null}
        </div>
        <Button type="submit" disabled={activating || !activateGuard.ready} aria-describedby={activateStatusId}>
          {isActive ? t("changeStart") : otherActiveName ? t("activateReplacing", { name: otherActiveName }) : t("activate")}
        </Button>
      </form>

      {isActive ? (
        <details ref={finishDetails} className="text-sm">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold underline">{t("finish")}</summary>
          <form method="post" onSubmit={finishGuard.onSubmit} className="mt-2 flex flex-col gap-3" noValidate>
            <input type="hidden" name="programId" value={programId} />
            <p>{t("finishWarning")}</p>
            <div id={finishStatusId} className="min-h-5">
              {finishState.error ? (
                <p role="alert" className="text-red-800">
                  {t(`errors.${finishState.error}`)}
                </p>
              ) : null}
              {finishSaved && !finishState.error ? <p role="status">{t("finishedDone")}</p> : null}
            </div>
            <Button type="submit" variant="secondary" disabled={finishing || !finishGuard.ready} aria-describedby={finishStatusId}>
              {t("finishConfirm")}
            </Button>
          </form>
        </details>
      ) : null}
    </Card>
  );
}
