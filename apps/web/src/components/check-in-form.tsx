"use client";

import { CHECK_IN_MAX_DAYS_BACK, discomfortZones, hasStrongDiscomfort, type CheckInField, type DiscomfortZone } from "@gym/shared";
import { useTranslations } from "next-intl";
import { startTransition, useActionState, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { saveCheckInAction, type CheckInState } from "@/app/actions/check-in";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, helpClass, inputClass, labelClass, selectClass, textareaClass } from "@/components/ui/field";
import { AlertIcon } from "@/components/ui/icons";
import { panelClass } from "@/components/ui/panel";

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

const numbers = (count: number) => Array.from({ length: count }, (_, index) => index + 1);

export function CheckInForm({ defaults, notesMax, checkedOn, dayLabel, isToday, timeZone, timeZoneFallback }: Props) {
  const t = useTranslations("CheckIn");
  const [state, formAction, pending] = useActionState<CheckInState, FormData>(saveCheckInAction, {});
  const [intensities, setIntensities] = useState<Record<string, string>>(
    Object.fromEntries((defaults?.discomforts ?? []).map((item) => [item.zone, String(item.intensity)])),
  );
  const ready = useHydrated();
  const statusRef = useRef<HTMLDivElement>(null);
  // Set when the person edits after a save, so "saved" does not stay next to answers that are not saved
  const [edited, setEdited] = useState(false);
  const strong = hasStrongDiscomfort(
    Object.values(intensities)
      .filter((value) => value !== "")
      .map((value) => ({ intensity: Number(value) })),
  );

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
    <form method="post" onSubmit={onSubmit} onChange={() => setEdited(true)} className={panelClass} noValidate>
      <h2 id="checkedOn-heading" tabIndex={-1} aria-describedby={describe("checkedOn")} className="text-xl font-bold tracking-tight outline-offset-2">
        {isToday ? (defaults ? t("editTitle") : t("todayTitle")) : defaults ? t("editDayTitle", { day: dayLabel }) : t("dayTitle", { day: dayLabel })}
      </h2>
      {checkedOnError ? (
        <FormMessage tone="error" id="checkedOn-error">
          {checkedOnError}
        </FormMessage>
      ) : null}
      <input type="hidden" name="checkedOn" value={checkedOn} />

      {/* One column on narrow screens, two from 768 px. The effort field has the longest label and its help, so it takes the whole row */}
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
        <Field id="sleepQuality" label={t("sleepQuality")} error={errorOf("sleepQuality")}>
          {(control) => (
            <select {...control} name="sleepQuality" defaultValue={defaults?.sleepQuality ?? ""} className={selectClass}>
              <option value="">{t("noAnswer")}</option>
              {numbers(5).map((value) => (
                <option key={value} value={value}>
                  {value} · {t(`quality.${value}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field id="sessionEffort" label={t("sessionEffort")} help={t("effortHelp")} helpId="effort-help" error={errorOf("sessionEffort")} className="md:col-span-2">
          {(control) => (
            <select {...control} name="sessionEffort" defaultValue={defaults?.sessionEffort ?? ""} className={selectClass}>
              <option value="">{t("noAnswer")}</option>
              {numbers(10).map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>

      <Field id="digestiveTolerance" label={t("digestiveTolerance")} help={t("digestiveHelp")} helpId="digestive-help" error={errorOf("digestiveTolerance")}>
        {(control) => (
          <select {...control} name="digestiveTolerance" defaultValue={defaults?.digestiveTolerance ?? ""} className={selectClass}>
            <option value="">{t("noAnswer")}</option>
            {numbers(5).map((value) => (
              <option key={value} value={value}>
                {value} · {t(`digestive.${value}`)}
              </option>
            ))}
          </select>
        )}
      </Field>

      <fieldset className="flex min-w-0 flex-col gap-4" aria-describedby={describe("discomforts", "discomfort-help")}>
        <legend className={`${labelClass} mb-2`}>{t("discomfortTitle")}</legend>
        <p id="discomfort-help" className={helpClass}>
          {t("discomfortHelp")}
        </p>
        {/* Two columns on narrow screens, three from 1024 px. Each zone is a full field with its own label */}
        <div className="grid grid-cols-1 gap-4 min-[360px]:grid-cols-2 lg:grid-cols-3">
          {discomfortZones.map((zone) => (
            <Field key={zone} id={`discomfort_${zone}`} label={t(`zones.${zone}`)}>
              {(control) => (
                <select
                  {...control}
                  name={`discomfort_${zone}`}
                  value={intensities[zone] ?? ""}
                  onChange={(event) => setIntensities((previous) => ({ ...previous, [zone]: event.target.value }))}
                  className={selectClass}
                >
                  <option value="">{t("noDiscomfort")}</option>
                  {numbers(10).map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ))}
        </div>
        {discomfortsError ? (
          <FormMessage tone="error" id="discomforts-error">
            {discomfortsError}
          </FormMessage>
        ) : null}
      </fieldset>

      <div role="status">
        {strong ? (
          <p className="flex items-start gap-3 rounded-2xl border-[1.5px] border-amber-800 bg-amber-50 px-4 py-3 text-base text-amber-950">
            <AlertIcon className="mt-0.5" />
            <span>{t("strongNotice")}</span>
          </p>
        ) : null}
      </div>

      <Field id="notes" label={t("notes")} help={t("notesHelp", { max: notesMax })} helpId="notes-help" error={errorOf("notes")}>
        {(control) => <textarea {...control} name="notes" autoComplete="off" rows={3} maxLength={notesMax} defaultValue={defaults?.notes ?? ""} className={textareaClass} />}
      </Field>

      <p className={helpClass}>
        {t("dayInfo", { zone: timeZone })}
        {timeZoneFallback ? ` ${t("timeZoneMissing")}` : ""}
      </p>

      <div ref={statusRef} tabIndex={-1} role="status" className="flex min-h-6 flex-col gap-1 text-base outline-offset-2">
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

      <Button type="submit" size="lg" disabled={pending || !ready} className="w-full disabled:opacity-60 sm:w-auto">
        {defaults ? t("update") : t("save")}
      </Button>
    </form>
  );
}
