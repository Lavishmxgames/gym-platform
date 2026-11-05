"use client";

import { discomfortZones, hasStrongDiscomfort, type CheckInField, type DiscomfortZone } from "@gym/shared";
import { useTranslations } from "next-intl";
import { startTransition, useActionState, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { saveCheckInAction, type CheckInState } from "@/app/actions/check-in";

export type CheckInDefaults = {
  sleepHours: number | null;
  sleepQuality: number | null;
  sessionEffort: number | null;
  notes: string | null;
  discomforts: { zone: DiscomfortZone; intensity: number }[];
};

type Props = {
  defaults: CheckInDefaults | null;
  notesMax: number;
  /** The day the form is for, the server checks it again when the form is sent */
  shownDay: string;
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
  ["sleepHours", "sleepHours"],
  ["sleepQuality", "sleepQuality"],
  ["sessionEffort", "sessionEffort"],
  ["discomforts", "discomfort_neck"],
  ["notes", "notes"],
];

const field = "min-h-11 min-w-0 rounded border border-neutral-500 px-3 py-2 text-base";
const numbers = (count: number) => Array.from({ length: count }, (_, index) => index + 1);

export function CheckInForm({ defaults, notesMax, shownDay, timeZone, timeZoneFallback }: Props) {
  const t = useTranslations("CheckIn");
  const [state, formAction, pending] = useActionState<CheckInState, FormData>(saveCheckInAction, {});
  const [intensities, setIntensities] = useState<Record<string, string>>(
    Object.fromEntries((defaults?.discomforts ?? []).map((item) => [item.zone, String(item.intensity)])),
  );
  const ready = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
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
  function send(form: HTMLFormElement, day?: string) {
    const data = new FormData(form);
    if (day) data.set("shownDay", day);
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
    return code ? t(`fieldErrors.${code}`, { max: notesMax }) : null;
  };
  const describe = (name: CheckInField, extra?: string) => [extra, fieldErrors[name] ? `${name}-error` : undefined].filter(Boolean).join(" ") || undefined;
  const fieldError = (name: CheckInField) => {
    const message = errorOf(name);
    return message ? (
      <p id={`${name}-error`} className="text-sm text-red-700">
        {message}
      </p>
    ) : null;
  };

  return (
    <form ref={formRef} method="post" onSubmit={onSubmit} onChange={() => setEdited(true)} className="flex flex-col gap-5" noValidate>
      <h2 className="text-lg font-medium">{defaults ? t("editTitle") : t("todayTitle")}</h2>
      <input type="hidden" name="shownDay" value={shownDay} />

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
        {fieldErrors.form ? <p className="text-red-700">{errorOf("form")}</p> : null}
        {state.error ? (
          <p className="text-red-700">{state.error === "invalid_input" ? t("errors.invalid_input", { max: notesMax }) : t(`errors.${state.error}`)}</p>
        ) : null}
        {state.error === "day_changed" && state.day ? (
          <button
            type="button"
            onClick={() => formRef.current && send(formRef.current, state.day)}
            className="mt-2 min-h-11 rounded border border-neutral-900 px-4"
          >
            {t("saveUnderNewDay", { day: state.day })}
          </button>
        ) : null}
        {state.saved && !state.error && !edited ? <p className="text-green-800">{t("saved")}</p> : null}
      </div>

      <button type="submit" disabled={pending || !ready} className="min-h-11 rounded bg-neutral-900 px-4 py-3 text-white disabled:opacity-60">
        {defaults ? t("update") : t("save")}
      </button>
    </form>
  );
}
