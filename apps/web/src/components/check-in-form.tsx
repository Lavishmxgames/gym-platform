"use client";

import { CHECK_IN_MAX_DAYS_BACK, discomfortZones, hasStrongDiscomfort, type CheckInField, type DiscomfortZone } from "@gym/shared";
import { useTranslations } from "next-intl";
import { startTransition, useActionState, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { saveCheckInAction, type CheckInState } from "@/app/actions/check-in";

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

const field = "min-h-11 min-w-0 rounded border border-neutral-500 px-3 py-2 text-base";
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
  const fieldError = (name: CheckInField) => {
    const message = errorOf(name);
    return message ? (
      <p id={`${name}-error`} className="text-sm text-red-800">
        {message}
      </p>
    ) : null;
  };

  return (
    <form method="post" onSubmit={onSubmit} onChange={() => setEdited(true)} className="flex flex-col gap-5" noValidate>
      <h2 id="checkedOn-heading" tabIndex={-1} aria-describedby={describe("checkedOn")} className="text-lg font-medium outline-offset-2">
        {isToday ? (defaults ? t("editTitle") : t("todayTitle")) : defaults ? t("editDayTitle", { day: dayLabel }) : t("dayTitle", { day: dayLabel })}
      </h2>
      {fieldError("checkedOn")}
      <input type="hidden" name="checkedOn" value={checkedOn} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="sleepHours" className="text-sm">
            {t("sleepHours")}
          </label>
          <input
            id="sleepHours"
            name="sleepHours" autoComplete="off"
            type="number"
            inputMode="decimal"
            min={0}
            max={24}
            step={0.1}
            defaultValue={defaults?.sleepHours ?? ""}
            aria-invalid={fieldErrors.sleepHours ? true : undefined}
            aria-describedby={describe("sleepHours")}
            className={field}
          />
          {fieldError("sleepHours")}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="sleepQuality" className="text-sm">
            {t("sleepQuality")}
          </label>
          <select
            id="sleepQuality"
            name="sleepQuality"
            defaultValue={defaults?.sleepQuality ?? ""}
            aria-invalid={fieldErrors.sleepQuality ? true : undefined}
            aria-describedby={describe("sleepQuality")}
            className={field}
          >
            <option value="">{t("noAnswer")}</option>
            {numbers(5).map((value) => (
              <option key={value} value={value}>
                {value} · {t(`quality.${value}`)}
              </option>
            ))}
          </select>
          {fieldError("sleepQuality")}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="sessionEffort" className="text-sm">
            {t("sessionEffort")}
          </label>
          <select
            id="sessionEffort"
            name="sessionEffort"
            defaultValue={defaults?.sessionEffort ?? ""}
            aria-invalid={fieldErrors.sessionEffort ? true : undefined}
            aria-describedby={describe("sessionEffort", "effort-help")}
            className={field}
          >
            <option value="">{t("noAnswer")}</option>
            {numbers(10).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
          {fieldError("sessionEffort")}
        </div>
      </div>
      <p id="effort-help" className="-mt-3 text-xs text-neutral-600">
        {t("effortHelp")}
      </p>

      <div className="flex flex-col gap-1">
        <label htmlFor="digestiveTolerance" className="text-sm">
          {t("digestiveTolerance")}
        </label>
        <select
          id="digestiveTolerance"
          name="digestiveTolerance"
          defaultValue={defaults?.digestiveTolerance ?? ""}
          aria-invalid={fieldErrors.digestiveTolerance ? true : undefined}
          aria-describedby={describe("digestiveTolerance", "digestive-help")}
          className={field}
        >
          <option value="">{t("noAnswer")}</option>
          {numbers(5).map((value) => (
            <option key={value} value={value}>
              {value} · {t(`digestive.${value}`)}
            </option>
          ))}
        </select>
        <p id="digestive-help" className="text-xs text-neutral-600">
          {t("digestiveHelp")}
        </p>
        {fieldError("digestiveTolerance")}
      </div>

      <fieldset className="flex flex-col gap-3" aria-describedby={describe("discomforts", "discomfort-help")}>
        <legend className="text-sm font-medium">{t("discomfortTitle")}</legend>
        <p id="discomfort-help" className="text-xs text-neutral-600">
          {t("discomfortHelp")}
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {discomfortZones.map((zone) => (
            <div key={zone} className="flex flex-col gap-1">
              <label htmlFor={`discomfort_${zone}`} className="text-sm">
                {t(`zones.${zone}`)}
              </label>
              <select
                id={`discomfort_${zone}`}
                name={`discomfort_${zone}`}
                value={intensities[zone] ?? ""}
                onChange={(event) => setIntensities((previous) => ({ ...previous, [zone]: event.target.value }))}
                className={field}
              >
                <option value="">{t("noDiscomfort")}</option>
                {numbers(10).map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        {fieldError("discomforts")}
      </fieldset>

      <div role="status">
        {strong ? <p className="rounded border border-amber-600 bg-amber-50 px-3 py-2 text-sm text-amber-950">{t("strongNotice")}</p> : null}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="notes" className="text-sm">
          {t("notes")}
        </label>
        <textarea
          id="notes"
          name="notes" autoComplete="off"
          rows={3}
          maxLength={notesMax}
          defaultValue={defaults?.notes ?? ""}
          aria-invalid={fieldErrors.notes ? true : undefined}
          aria-describedby={describe("notes", "notes-help")}
          className="min-h-11 rounded border border-neutral-500 px-3 py-2 text-base"
        />
        <span id="notes-help" className="text-xs text-neutral-600">
          {t("notesHelp", { max: notesMax })}
        </span>
        {fieldError("notes")}
      </div>

      <p className="text-xs text-neutral-600">
        {t("dayInfo", { zone: timeZone })}
        {timeZoneFallback ? ` ${t("timeZoneMissing")}` : ""}
      </p>

      <div ref={statusRef} tabIndex={-1} role="status" className="min-h-5 text-sm outline-offset-2">
        {fieldErrors.form ? <p className="text-red-800">{errorOf("form")}</p> : null}
        {state.error ? (
          <p className="text-red-800">{state.error === "invalid_input" ? t("errors.invalid_input", { max: notesMax }) : t(`errors.${state.error}`)}</p>
        ) : null}
        {state.saved && !state.error && !edited ? <p className="text-green-800">{t("saved")}</p> : null}
      </div>

      <button type="submit" disabled={pending || !ready} className="min-h-11 rounded bg-neutral-900 px-4 py-3 text-white disabled:opacity-60">
        {defaults ? t("update") : t("save")}
      </button>
    </form>
  );
}
