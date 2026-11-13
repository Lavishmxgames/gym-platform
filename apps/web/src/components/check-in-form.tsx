"use client";

import { CHECK_IN_MAX_DAYS_BACK, discomfortZones, hasStrongDiscomfort, type CheckInField, type DiscomfortZone } from "@gym/shared";
import { useTranslations } from "next-intl";
import { startTransition, useActionState, useEffect, useRef, useState, useSyncExternalStore, type FocusEvent, type FormEvent } from "react";
import { saveCheckInAction, type CheckInState } from "@/app/actions/check-in";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FormMessage, helpClass, inputClass, textareaClass } from "@/components/ui/field";
import { AlertIcon } from "@/components/ui/icons";
import { ScaleField } from "@/components/ui/scale-field";
import { Section } from "@/components/ui/section";
import { keepClearOfBar } from "@/lib/keep-clear-of-bar";

export type CheckInDefaults = {
  sleepHours: number | null;
  sleepQuality: number | null;
  sessionEffort: number | null;
  digestiveTolerance: number | null;
  notes: string | null;
  discomforts: { zone: DiscomfortZone; intensity: number }[];
};

type Props = {
  defaults: CheckInDefaults | null;
  notesMax: number;
  /** The day the form is for, chosen with the day picker of the page. The server checks the window again when it is sent */
  checkedOn: string;
  /** The day written for a person, such as "Tuesday, 3 November 2026" */
  dayLabel: string;
  /** The day is today in the time zone of the person */
  isToday: boolean;
  timeZone: string;
  /** The profile has no usable time zone and UTC is used */
  timeZoneFallback: boolean;
};

// False on the server and while React hydrates, true afterwards. Until then the form cannot be sent: without the
// handler a native submit would be a GET with the health answers in the address, and a disabled default button
// also stops the implicit submit of the Enter key
const subscribeNothing = () => () => undefined;
const useHydrated = () => useSyncExternalStore(subscribeNothing, () => true, () => false);

/** First field with a problem, in the order of the screen. The element to focus after a failed save. */
const focusOrder: [CheckInField, string][] = [
  ["checkedOn", "checkedOn-heading"],
  ["sleepHours", "sleepHours"],
  ["sleepQuality", "sleepQuality"],
  ["sessionEffort", "sessionEffort"],
  ["digestiveTolerance", "digestiveTolerance"],
  ["discomforts", "discomfort_neck"],
  ["notes", "notes"],
];

const isStrong = (value: string | undefined) => Boolean(value) && hasStrongDiscomfort([{ intensity: Number(value) }]);

const numbers = (count: number) => Array.from({ length: count }, (_, index) => index + 1);

/**
 * The daily check-in in five blocks of the page anatomy: sleep, how you feel, discomfort, notes and the save bar (the weight
 * is its own form, it sits right under this one). The fields, the validation, the action and the guarded submit are the ones of
 * ADR 0010 and 0013, only the layout is new.
 */
export function CheckInForm({ defaults, notesMax, checkedOn, dayLabel, isToday, timeZone, timeZoneFallback }: Props) {
  const t = useTranslations("CheckIn");
  const [state, formAction, pending] = useActionState<CheckInState, FormData>(saveCheckInAction, {});
  const [intensities, setIntensities] = useState<Record<string, string>>(
    Object.fromEntries((defaults?.discomforts ?? []).map((item) => [item.zone, String(item.intensity)])),
  );
  const ready = useHydrated();
  const statusRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  // Set when the person edits after a save, so "saved" does not stay next to answers that are not saved
  const [edited, setEdited] = useState(false);
  // The action is called by hand and not through the action prop of the form: React resets the fields of a
  // form after its action, and a person who made a mistake would lose everything they typed
  function send(form: HTMLFormElement) {
    const data = new FormData(form);
    setEdited(false);
    startTransition(() => formAction(data));
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready) return;
    send(event.currentTarget);
  }

  // The save bar sticks over the bottom of the page on a phone: the field the keyboard focuses is moved clear of it (WCAG 2.4.11)
  function onFocus(event: FocusEvent<HTMLFormElement>) {
    keepClearOfBar(event.target as Element, barRef.current);
  }

  // The strong discomfort notice shows next to the zone in use. The sticky save bar can sit over it (it comes in below the chips, after the
  // choice), so when a notice appears it is checked against the bar and the page scrolls only if it is covered, just enough to clear it.
  // Never when the notice was already there (moving between chips with the arrow keys) and never when it is visible: no jump
  const formRef = useRef<HTMLFormElement>(null);
  const shownNotices = useRef<Set<DiscomfortZone>>(new Set(discomfortZones.filter((zone) => isStrong(intensities[zone]))));
  const strongKey = discomfortZones.filter((zone) => isStrong(intensities[zone])).join(",");
  useEffect(() => {
    const now = new Set<DiscomfortZone>(strongKey ? (strongKey.split(",") as DiscomfortZone[]) : []);
    for (const zone of now) {
      if (shownNotices.current.has(zone)) continue;
      const notice = formRef.current?.querySelector(`#discomfort_${zone} [data-clear-of-bar]`);
      if (notice) keepClearOfBar(notice, barRef.current, window, true);
    }
    shownNotices.current = now;
  }, [strongKey]);

  // After a failed save the focus goes to the first field with a problem, or to the message when there is none
  useEffect(() => {
    if (!state.error) return;
    const target = focusOrder.find(([name]) => state.fieldErrors?.[name]);
    const element = target ? document.getElementById(target[1]) : null;
    (element ?? statusRef.current)?.focus();
  }, [state]);

  const fieldErrors = state.fieldErrors ?? {};
  const errorOf = (name: CheckInField) => {
    const code = fieldErrors[name];
    return code ? t(`fieldErrors.${code}`, { max: notesMax, days: CHECK_IN_MAX_DAYS_BACK }) : null;
  };
  const describe = (name: CheckInField, extra?: string) => [extra, fieldErrors[name] ? `${name}-error` : undefined].filter(Boolean).join(" ") || undefined;
  const checkedOnError = errorOf("checkedOn");
  const discomfortsError = errorOf("discomforts");

  return (
    <form ref={formRef} method="post" onSubmit={onSubmit} onFocus={onFocus} onChange={() => setEdited(true)} className="flex flex-col gap-7 sm:gap-8 lg:gap-10" noValidate>
      <div className="flex flex-col gap-1">
        <h2 id="checkedOn-heading" tabIndex={-1} aria-describedby={describe("checkedOn")} className="text-lg font-bold tracking-tight text-ink outline-offset-2">
          {isToday ? (defaults ? t("editTitle") : t("todayTitle")) : defaults ? t("editDayTitle", { day: dayLabel }) : t("dayTitle", { day: dayLabel })}
        </h2>
        <p className={helpClass}>
          {t("dayInfo", { zone: timeZone })}
          {timeZoneFallback ? ` ${t("timeZoneMissing")}` : ""}
        </p>
        {checkedOnError ? (
          <FormMessage tone="error" id="checkedOn-error">
            {checkedOnError}
          </FormMessage>
        ) : null}
      </div>
      <input type="hidden" name="checkedOn" value={checkedOn} />

      {/* One column on narrow screens, two from 768 px */}
      <Section id="sleep" title={t("sections.sleep")}>
        <Card level="secondary">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <Field id="sleepHours" label={t("sleepHours")} error={errorOf("sleepHours")}>
              {(control) => (
                <input
                  {...control}
                  name="sleepHours"
                  autoComplete="off"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={24}
                  step={0.1}
                  defaultValue={defaults?.sleepHours ?? ""}
                  className={inputClass}
                />
              )}
            </Field>
            <ScaleField
              id="sleepQuality"
              name="sleepQuality"
              legend={t("sleepQuality")}
              error={errorOf("sleepQuality")}
              emptyLabel={t("noAnswer")}
              options={numbers(5).map((value) => ({ value: String(value), label: `${value} · ${t(`quality.${value}`)}` }))}
              defaultValue={defaults?.sleepQuality ?? null}
            />
          </div>
        </Card>
      </Section>

      <Section id="feel" title={t("sections.feel")}>
        <Card level="secondary">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <ScaleField
              id="sessionEffort"
              name="sessionEffort"
              legend={t("sessionEffort")}
              help={t("effortHelp")}
              helpId="effort-help"
              error={errorOf("sessionEffort")}
              emptyLabel={t("noAnswer")}
              options={numbers(10).map((value) => ({ value: String(value), label: String(value) }))}
              defaultValue={defaults?.sessionEffort ?? null}
            />
            <ScaleField
              id="digestiveTolerance"
              name="digestiveTolerance"
              legend={t("digestiveTolerance")}
              help={t("digestiveHelp")}
              helpId="digestive-help"
              error={errorOf("digestiveTolerance")}
              emptyLabel={t("noAnswer")}
              options={numbers(5).map((value) => ({ value: String(value), label: `${value} · ${t(`digestive.${value}`)}` }))}
              defaultValue={defaults?.digestiveTolerance ?? null}
            />
          </div>
        </Card>
      </Section>

      <Section id="discomfort" title={t("discomfortTitle")}>
        <Card level="secondary">
          <fieldset className="flex min-w-0 flex-col gap-4" aria-labelledby="discomfort-title" aria-describedby={describe("discomforts", "discomfort-help")}>
            <p id="discomfort-help" className={helpClass}>
              {t("discomfortHelp")}
            </p>
            {/* The strong discomfort notice (from intensity 7) shows inside the zone being used, in a live region that is always in the page, so
                it is announced and next to the radios. The page scrolls only when the sticky bar covers it (see the effect above) */}
            {/* One column below 360 px, two from there, three from 1024 px. Each zone is a group of radios with its own legend */}
            <div className="grid grid-cols-1 gap-4 min-[360px]:grid-cols-2 lg:grid-cols-3">
              {discomfortZones.map((zone) => (
                <ScaleField
                  key={zone}
                  id={`discomfort_${zone}`}
                  name={`discomfort_${zone}`}
                  legend={t(`zones.${zone}`)}
                  emptyLabel={t("noDiscomfort")}
                  options={numbers(10).map((value) => ({ value: String(value), label: String(value) }))}
                  defaultValue={intensities[zone] ? Number(intensities[zone]) : null}
                  onSelect={(value) => setIntensities((previous) => ({ ...previous, [zone]: value }))}
                  status={
                    isStrong(intensities[zone]) ? (
                      <p data-clear-of-bar className="flex items-start gap-3 rounded-2xl border-[1.5px] border-amber-800 bg-amber-50 px-4 py-3 text-base text-amber-950">
                        <AlertIcon className="mt-0.5" />
                        <span>{t("strongNotice")}</span>
                      </p>
                    ) : null
                  }
                />
              ))}
            </div>
            {discomfortsError ? (
              <FormMessage tone="error" id="discomforts-error">
                {discomfortsError}
              </FormMessage>
            ) : null}
          </fieldset>
        </Card>
      </Section>

      <Section id="notes" title={t("sections.notes")}>
        <Card level="secondary">
          <Field id="notes" label={t("notes")} help={t("notesHelp", { max: notesMax })} helpId="notes-help" error={errorOf("notes")}>
            {(control) => <textarea {...control} name="notes" autoComplete="off" rows={3} maxLength={notesMax} defaultValue={defaults?.notes ?? ""} className={textareaClass} />}
          </Field>
        </Card>
      </Section>

      {/* Below 1024 px, and when the viewport is tall enough, the bar sticks above the bottom navigation while the form is on screen (see
          globals.css). It ends with the form, so it never covers what comes after it (the weight, the days, the notice). Otherwise it is
          the last block of the form. It holds the status, so the saved word and the errors sit next to the button that was pressed.
          It is the one filled button of the screen */}
      <div data-save-bar ref={barRef} className="flex flex-col rounded-3xl border border-gray/25 bg-surface p-4 shadow-lg sm:p-5 lg:shadow-none">
        <div ref={statusRef} tabIndex={-1} role="status" className="mb-3 flex flex-col gap-1 text-base outline-offset-2 empty:mb-0">
          {fieldErrors.form ? (
            <FormMessage tone="error" size="base">
              {errorOf("form")}
            </FormMessage>
          ) : null}
          {state.error ? (
            <FormMessage tone="error" size="base">
              {state.error === "invalid_input" ? t("errors.invalid_input", { max: notesMax }) : t(`errors.${state.error}`)}
            </FormMessage>
          ) : null}
          {state.saved && !state.error && !edited ? (
            <FormMessage tone="success" size="base">
              {t("saved")}
            </FormMessage>
          ) : null}
        </div>
        <Button type="submit" size="lg" disabled={pending || !ready} className="w-full disabled:opacity-60 sm:w-auto sm:self-start">
          {defaults ? t("update") : t("save")}
        </Button>
      </div>
    </form>
  );
}
