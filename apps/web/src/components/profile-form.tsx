"use client";

import type { ProfileRow } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { saveProfileAction, type ProfileState } from "@/app/actions/profile";

type Props = { initial: ProfileRow; timeZones: string[]; saved: boolean };

export function ProfileForm({ initial, timeZones, saved }: Props) {
  const t = useTranslations("Settings");
  const [state, formAction, pending] = useActionState<ProfileState, FormData>(saveProfileAction, {});
  const statusId = useId();
  const select = "min-h-11 rounded border border-neutral-500 px-3 py-2 text-base";

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("displayName")}</span>
        <input
          name="displayName"
          type="text"
          defaultValue={initial.display_name ?? ""}
          maxLength={60}
          autoComplete="nickname"
          aria-describedby={statusId}
          aria-invalid={state.error ? true : undefined}
          className={select}
        />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span>{t("language")}</span>
        <select name="locale" defaultValue={initial.locale} className={select}>
          <option value="es">{t("languages.es")}</option>
          <option value="en">{t("languages.en")}</option>
        </select>
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span>{t("weightUnit")}</span>
        <select name="weightUnit" defaultValue={initial.weight_unit} className={select}>
          <option value="kg">{t("units.kg")}</option>
          <option value="lb">{t("units.lb")}</option>
        </select>
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span>{t("distanceUnit")}</span>
        <select name="distanceUnit" defaultValue={initial.distance_unit} className={select}>
          <option value="km">{t("units.km")}</option>
          <option value="mi">{t("units.mi")}</option>
        </select>
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span>{t("timeZone")}</span>
        <select name="timeZone" defaultValue={initial.timezone} className={select}>
          {timeZones.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </select>
      </label>

      <div id={statusId} aria-live="polite" className="min-h-5 text-sm">
        {state.error ? <p className="text-red-800">{t(`errors.${state.error}`)}</p> : null}
        {saved && !state.error ? <p className="text-green-800">{t("saved")}</p> : null}
      </div>

      <button type="submit" disabled={pending} className="min-h-11 rounded bg-neutral-900 px-4 py-2 text-white disabled:opacity-60">
        {t("save")}
      </button>
    </form>
  );
}
