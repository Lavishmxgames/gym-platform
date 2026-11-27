"use client";

import type { MenuStatus } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { activateMenuAction, finishMenuAction, removeMenuAction, type MenuState } from "@/app/actions/nutrition-menus";
import { Button } from "@/components/ui/button";
import { FormMessage, helpClass, inputClass, labelClass } from "@/components/ui/field";
import { Panel, panelTitleClass } from "@/components/ui/panel";
import { summaryLinkClass } from "@/components/ui/text-link";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { formatDay } from "@/lib/format";

type Props = {
  planId: string;
  status: MenuStatus;
  /** The start date the menu has, or null */
  startsOn: string | null;
  /** Today in the time zone of the person, the default of the date field */
  today: string;
  /** The first and the last day the database accepts, the same window as activate_meal_plan */
  min: string;
  max: string;
  /** The name of the other menu that is active, which activating this one finishes, or null */
  otherActiveName: string | null;
  /** The menu has at least one line. A draft with none cannot be activated (the database refuses it) */
  hasLines: boolean;
};

/** Every refusal is a fixed sentence of the Nutrition.errors group, in plain ink: a menu is never a verdict, and red is for a field that cannot be saved */
function ErrorLine({ error }: { error: NonNullable<MenuState["error"]> }) {
  const errors = useTranslations("Nutrition.errors");
  return (
    <FormMessage tone="neutral" role="alert" size="base">
      {errors(error)}
    </FormMessage>
  );
}

/**
 * A short question in the same line, like the workout discard and the targets: the first step is a text link, the second is a question with two outlined
 * buttons, and the focus goes to the safe answer, No. Used to finish and to remove a menu. It posts the id of the menu by hand once React hydrates
 */
function InlineConfirm({ state, send, pending, planId, trigger, question, yes, no }: {
  /** The state of the action, owned by the parent so a confirmation can outlive this control (a finished menu has no finish link any more) */
  state: MenuState;
  send: (formData: FormData) => void;
  pending: boolean;
  planId: string;
  trigger: string;
  question: string;
  yes: string;
  no: string;
}) {
  const [asking, setAsking] = useState(false);
  const guard = useGuardedSubmit(send);
  return (
    <div className="flex flex-col items-start gap-2">
      {asking ? (
        <form method="post" onSubmit={guard.onSubmit} role="group" aria-label={question} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="planId" value={planId} />
          <span className="text-base text-ink">{question}</span>
          <Button type="submit" variant="secondary" disabled={pending || !guard.ready}>
            {yes}
          </Button>
          <Button variant="secondary" onClick={() => setAsking(false)} autoFocus>
            {no}
          </Button>
        </form>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className={summaryLinkClass}>
          {trigger}
        </button>
      )}
      <div aria-live="polite">{state.error ? <ErrorLine error={state.error} /> : null}</div>
    </div>
  );
}

/**
 * Activate, finish and remove one menu (issue 212, ADR 0015). Activating asks for a start date (today by default, inside the window the database enforces) and
 * says first which menu it finishes. A finished menu has nothing to activate or finish and is only removed. The forms are sent from a handler once React
 * hydrates (a native submit would be a GET with the menu in the address) and the buttons wait until then. There is ONE filled button on the screen, the one
 * that activates a draft: every other control is outlined or a text link
 */
export function MenuActions({ planId, status, startsOn, today, min, max, otherActiveName, hasLines }: Props) {
  const t = useTranslations("Nutrition.menus.activation");
  const n = useTranslations("Nutrition");
  const locale = useLocale();
  const titleId = useId();
  const statusId = useId();
  const [state, activate, activating] = useActionState<MenuState, FormData>(activateMenuAction, {});
  const guard = useGuardedSubmit(activate);
  const [finishState, finish, finishing] = useActionState<MenuState, FormData>(finishMenuAction, {});
  const [removeState, remove, removing] = useActionState<MenuState, FormData>(removeMenuAction, {});

  const isActive = status === "active";
  const startsInFuture = startsOn !== null && startsOn > today;
  // The day in the date field, followed as the person edits it: the sentence about the previous menu shows when it is after today (health reviewer decision 5)
  const initialDay = startsOn !== null && startsOn >= min && startsOn <= max ? startsOn : today;
  const [chosenDay, setChosenDay] = useState(initialDay);
  const showFuture = !isActive && otherActiveName !== null && chosenDay > today;
  const canActivate = hasLines || isActive;

  const dateForm = (
    <form method="post" onSubmit={guard.onSubmit} className="flex flex-col gap-4" noValidate aria-labelledby={titleId}>
      <input type="hidden" name="planId" value={planId} />
      <label className="flex flex-col gap-2">
        <span className={labelClass}>{t("dateLabel")}</span>
        <input
          type="date"
          name="startsOn"
          autoComplete="off"
          required
          defaultValue={initialDay}
          onChange={(event) => setChosenDay(event.target.value)}
          min={min}
          max={max}
          aria-describedby={showFuture ? `${statusId}-help ${statusId}-future` : `${statusId}-help`}
          aria-invalid={state.error === "out_of_window" ? true : undefined}
          className={inputClass}
        />
      </label>
      <p id={`${statusId}-help`} className={helpClass}>
        {t("dateHelp", { min: formatDay(min, locale), max: formatDay(max, locale) })}
        {isActive ? ` ${t("changeStartHelp")}` : ""}
      </p>
      {!isActive && otherActiveName ? (
        <p role="note" className="rounded-2xl border-2 border-dashed border-royal px-4 py-3 text-base font-semibold text-ink">
          {t("replaces", { name: otherActiveName })}
        </p>
      ) : null}
      {showFuture ? (
        <p id={`${statusId}-future`} className={helpClass}>
          {t("replacesFuture")}
        </p>
      ) : null}
      {!canActivate ? <p className="text-base text-ink">{t("emptyHelp")}</p> : null}
      <div id={statusId} aria-live="polite" className="min-h-0">
        {state.error ? <ErrorLine error={state.error} /> : null}
      </div>
      <Button type="submit" variant={isActive ? "secondary" : "primary"} disabled={activating || !guard.ready || !canActivate} aria-describedby={statusId} className="self-start max-sm:w-full">
        {isActive ? t("saveDate") : otherActiveName ? t("activateReplacing", { name: otherActiveName }) : t("activate")}
      </Button>
    </form>
  );

  return (
    <div className="flex flex-col gap-6">
      {/* The confirmation of finishing sits outside the panel: a finished menu has no panel any more */}
      <div aria-live="polite" className="min-h-0">
        {finishState.saved && !finishState.error ? (
          <FormMessage tone="neutral" role="status" size="base">
            {t("finished")}
          </FormMessage>
        ) : null}
      </div>
      {status === "finished" ? null : (
        <Panel aria-labelledby={titleId}>
          <h2 id={titleId} className={panelTitleClass}>
            {isActive ? t("startTitle") : t("title")}
          </h2>
          {isActive && startsOn ? <p className="text-base text-ink">{startsInFuture ? t("startsOn", { date: formatDay(startsOn, locale) }) : t("startedOn", { date: formatDay(startsOn, locale) })}</p> : null}
          {/* The confirmation sits OUTSIDE the form: once the menu is active the date form moves into a closed details, and a message inside it would be hidden */}
          <div aria-live="polite" className="min-h-0">
            {state.saved && !state.error ? (
              <FormMessage tone="neutral" role="status" size="base">
                {state.finishedPrevious ? t("activatedPrevious") : t("activated")}
              </FormMessage>
            ) : null}
          </div>
          {isActive ? null : <p className="max-w-prose text-base text-gray">{t("intro")}</p>}
          {isActive ? (
            <details className="group border-t border-gray/25 pt-2">
              <summary className={summaryLinkClass}>{t("changeStart")}</summary>
              <div className="mt-3">{dateForm}</div>
            </details>
          ) : (
            dateForm
          )}
          {isActive ? (
            <div className="flex flex-col gap-2 border-t border-gray/25 pt-2">
              <p className={helpClass}>{t("finishHelp")}</p>
              <InlineConfirm state={finishState} send={finish} pending={finishing} planId={planId} trigger={t("finish")} question={t("finishQuestion")} yes={t("finishYes")} no={n("cancel")} />
            </div>
          ) : null}
        </Panel>
      )}
      <div className="flex flex-col gap-2 border-t border-gray/25 pt-4">
        <InlineConfirm state={removeState} send={remove} pending={removing} planId={planId} trigger={t("remove")} question={t("removeQuestion")} yes={n("removeYes")} no={n("cancel")} />
      </div>
    </div>
  );
}
