"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { finishWorkoutAction } from "@/app/actions/workouts";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/components/use-guarded-submit";
import type { FinishSummary } from "@/lib/finish-summary";

/** A Yes this soon after opening is taken for the second tap of a double tap, which can land on it in the bottom sheet */
const CONFIRM_DELAY_MS = 500;

/**
 * The one control that finishes an open workout, used at the top and at the bottom of the workout and on Today. The button
 * is outlined (one filled button per screen, ADR 0014) and only opens the confirmation, because finishing cannot be
 * undone. The form of `finishWorkoutAction` exists only inside the open dialog, and the button stays disabled until the
 * page hydrates: with no JavaScript nothing can finish a workout without being asked first.
 * `tone` is the surface it sits on: "dark" is the navy card, "light" the stone one.
 * `pastDay` is the written day of a log dated before the day it was opened (issue 325): it shows next to the button and in the
 * confirmation, because the day of a finished workout cannot be changed.
 */
export function FinishWorkout({ logId, summary, tone, pastDay = null }: { logId: string; summary: FinishSummary; tone: "light" | "dark"; pastDay?: string | null }) {
  const t = useTranslations("Log");
  const tf = useTranslations("FinishWorkout");
  const ready = useHydrated();
  const [opener, setOpener] = useState<HTMLButtonElement | null>(null);
  return (
    <div className="flex flex-col gap-2">
      {pastDay === null ? null : <p className={`text-sm font-semibold ${tone === "dark" ? "text-surface" : "text-ink"}`}>{tf("datedOn", { day: pastDay })}</p>}
      <Button
        variant={tone === "dark" ? "outline" : "secondary"}
        disabled={!ready}
        onClick={(event) => {
          // Safari does not focus a button on a tap, and the focus has to come back here
          event.currentTarget.focus();
          setOpener(event.currentTarget);
        }}>
        {t("finish")}
      </Button>
      {opener ? <FinishDialog logId={logId} summary={summary} pastDay={pastDay} opener={opener} onClose={() => setOpener(null)} /> : null}
    </div>
  );
}

/**
 * A native modal `dialog`: the browser keeps the focus inside and closes it with Escape. A bottom sheet on a phone and a
 * centered box from 640 px. It starts on the safe answer. Once the form is sent it cannot be sent or dismissed again,
 * and it goes away when the action has answered, so the error message of the page is in view.
 */
function FinishDialog({ logId, summary, pastDay, opener, onClose }: { logId: string; summary: FinishSummary; pastDay: string | null; opener: HTMLElement; onClose: () => void }) {
  const t = useTranslations("FinishWorkout");
  const ref = useRef<HTMLDialogElement>(null);
  // A ref, not state: a second tap can arrive before React draws the disabled button
  const sent = useRef(false);
  const openedAt = useRef(Number.POSITIVE_INFINITY);
  const titleId = useId();
  const textId = useId();

  // Not closed in the cleanup: React runs the effect twice in development, and closing there would shut the dialog at once
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    openedAt.current = Date.now();
    // The first plain button is "Keep logging", the safe answer
    dialog?.querySelector<HTMLButtonElement>('button[type="button"]')?.focus();
    // Without scrolling: after a failure from the bottom button the message at the top stays where the page put it
    return () => opener.focus({ preventScroll: true });
  }, [opener]);

  const { planned } = summary;
  let text: string;
  if (summary.sets === 0) {
    text = t(planned ? "noSetsSession" : "noSetsFree");
  } else {
    const logged = t("summary", { sets: summary.sets, exercises: summary.exercises });
    const left = planned && planned.lines > 0 ? (planned.pending > 0 ? t("pending", { count: planned.pending }) : t("nonePending")) : null;
    text = left ? `${logged} ${left}` : logged;
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={textId}
      onCancel={(event) => {
        if (sent.current) event.preventDefault();
      }}
      onClose={() => {
        // A browser may close it on a second Escape even when the first was refused: while the answer is pending it stays
        if (sent.current) ref.current?.showModal();
        else onClose();
      }}
      onClick={(event) => {
        // A tap on the dim background is the same as "Keep logging"
        if (event.target === ref.current && !sent.current) onClose();
      }}
      className="m-0 mt-auto max-h-dvh w-full max-w-none overflow-y-auto rounded-t-[28px] bg-stone p-0 text-left text-ink [--focus-ring:var(--color-focus)] backdrop:bg-ink/60 sm:m-auto sm:max-w-md sm:rounded-[28px]">
      <div className="flex flex-col gap-4 px-4 pb-8 pt-6 sm:p-7">
        <h2 id={titleId} className="text-section font-bold tracking-tight text-ink">
          {t("question")}
        </h2>
        <div id={textId} className="flex flex-col gap-3">
          <p className="text-base text-ink">{text}</p>
          {pastDay === null ? null : <p className="text-base font-semibold text-ink">{t("datedFinal", { day: pastDay })}</p>}
          <p className="text-sm text-gray">{t("final")}</p>
        </div>
        <form
          action={finishWorkoutAction}
          onSubmit={(event) => {
            if (sent.current || Date.now() - openedAt.current < CONFIRM_DELAY_MS) {
              event.preventDefault();
              return;
            }
            sent.current = true;
          }}>
          <input type="hidden" name="workoutLogId" value={logId} />
          <Answers
            onKeep={onClose}
            onAnswered={() => {
              sent.current = false;
              onClose();
            }}
          />
        </form>
      </div>
    </dialog>
  );
}

/** The two answers, inside the form so they know when it is being sent */
function Answers({ onKeep, onAnswered }: { onKeep: () => void; onAnswered: () => void }) {
  const t = useTranslations("FinishWorkout");
  const { pending } = useFormStatus();
  const wasPending = useRef(false);

  useEffect(() => {
    if (pending) wasPending.current = true;
    else if (wasPending.current) {
      wasPending.current = false;
      onAnswered();
    }
  }, [pending, onAnswered]);

  return (
    <div className="flex flex-col gap-3">
      <Button type="submit" variant="primary" disabled={pending}>
        {t("confirm")}
      </Button>
      <Button variant="secondary" disabled={pending} onClick={onKeep}>
        {t("keep")}
      </Button>
    </div>
  );
}
