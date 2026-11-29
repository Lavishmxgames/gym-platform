"use client";

import { isCalendarDay, OTHER_DAY } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { startPlannedWorkoutAction } from "@/app/actions/workouts";
import { Button } from "@/components/ui/button";
import { helpClass, inputClass, labelClass } from "@/components/ui/field";
import { useHydrated } from "@/components/use-guarded-submit";
import { formatDayMonth } from "@/lib/format";
import type { PastSessionModel } from "./types";

// As in the bar selector: the real radio is visually hidden but stays in the tab order, its label is the target and carries the focus
// ring. The drawn circle fills when chosen, so the choice never depends on colour alone
const optionClass =
  "group relative flex min-h-13 items-center gap-3 rounded-2xl border-[1.5px] border-gray bg-surface px-4 py-2 text-base text-ink has-checked:border-royal has-checked:bg-tint has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus";
const markClass = "size-5 shrink-0 rounded-full border-2 border-gray bg-surface group-has-checked:border-[6px] group-has-checked:border-royal";

type Choice = "planned" | "today" | "other";

/**
 * Log a past session: which day it was done, then start (issue 325). The planned day is the default. The texts of the days arrive
 * written by the server. The radios and the date field are plain form fields, so the form can be sent before the page is interactive
 * or without JavaScript. Then the button names no day, and the server refuses a date typed next to another choice instead of ignoring
 * it. Once interactive, the page reads what is already in the fields, the button names the chosen day, and choosing the planned day or
 * today empties the date field, so text left there never blocks them.
 */
export function PastSessionStart({ workoutId, programId, past }: { workoutId: string; programId: string; past: PastSessionModel }) {
  const t = useTranslations("Programs.session.past");
  const locale = useLocale();
  const id = useId();
  const ready = useHydrated();
  const form = useRef<HTMLFormElement>(null);
  const date = useRef<HTMLInputElement>(null);
  const [choice, setChoice] = useState<Choice>("planned");
  const [otherDay, setOtherDay] = useState("");

  /** Marks the radio of "another day" when a date is written while the default is chosen or while typing */
  const chooseOther = () => {
    const other = form.current?.querySelector<HTMLInputElement>(`input[name="day"][value="${OTHER_DAY}"]`);
    if (other) other.checked = true;
    setChoice("other");
  };

  // What was chosen or typed before the page was interactive. A date typed with the default still chosen means that date. With today
  // chosen both stay as they are, and the server asks which one is meant
  useEffect(() => {
    const checked = form.current?.querySelector<HTMLInputElement>('input[name="day"]:checked')?.value;
    const typed = date.current?.value ?? "";
    setOtherDay(typed);
    if (checked === OTHER_DAY) setChoice("other");
    else if (checked === past.today.day) setChoice("today");
    else if (typed) chooseOther();
    // Only once, when the page becomes interactive
  }, []);

  const pick = (value: Choice) => {
    setChoice(value);
    if (value === "other") return;
    if (date.current) date.current.value = "";
    setOtherDay("");
  };

  const otherValid = isCalendarDay(otherDay) && otherDay >= past.min && otherDay <= past.today.day;
  // No day is named while the page is not interactive, nor while the fields disagree
  const fixed = choice === "planned" ? past.planned : choice === "today" ? past.today : null;
  const chosen = !ready ? null : fixed ? (otherDay === "" || otherDay === fixed.day ? fixed.short : null) : otherValid ? formatDayMonth(otherDay, locale) : null;

  const radio = (value: Choice, formValue: string, text: string) => (
    <label className={optionClass}>
      <input type="radio" name="day" value={formValue} defaultChecked={value === "planned"} onChange={() => pick(value)} autoComplete="off" className="sr-only" />
      <span aria-hidden="true" className={markClass} />
      <span className="min-w-0">{text}</span>
    </label>
  );

  return (
    <form
      ref={form}
      action={startPlannedWorkoutAction}
      // React empties a form after its action: the state goes back with it, so the button never names another day than the radios
      onReset={() => {
        setChoice("planned");
        setOtherDay("");
      }}
      className="flex flex-col gap-4"
    >
      <input type="hidden" name="workoutId" value={workoutId} />
      <input type="hidden" name="programId" value={programId} />
      <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={`${id}-note`}>
        <legend className={`${labelClass} mb-2`}>{t("question")}</legend>
        {radio("planned", past.planned.day, t("planned", { day: past.planned.text }))}
        {radio("today", past.today.day, t("today", { day: past.today.text }))}
        {radio("other", OTHER_DAY, t("other"))}
        <label className="flex flex-col gap-2">
          <span className={helpClass}>{t("dateLabel", { min: past.minText, max: past.maxText })}</span>
          <input
            ref={date}
            type="date"
            name="otherDay"
            autoComplete="off"
            min={past.min}
            max={past.today.day}
            required={choice === "other"}
            onChange={(event) => {
              setOtherDay(event.target.value);
              // Writing a date chooses "another day", so a date is never typed and then ignored
              if (event.target.value) chooseOther();
            }}
            className={inputClass}
          />
        </label>
      </fieldset>
      <p id={`${id}-note`} className={helpClass}>
        {t("note")}
      </p>
      <Button type="submit" variant="primary" className="w-full">
        {chosen === null ? t("startNoDay") : t("start", { day: chosen })}
      </Button>
    </form>
  );
}
