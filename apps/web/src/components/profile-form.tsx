"use client";

import type { ProfileRow } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { saveProfileAction, type ProfileState } from "@/app/actions/profile";
import { AccountCard, accountRowLabelClass } from "@/components/ui/account-card";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, helpClass, inputClass, labelClass, selectClass } from "@/components/ui/field";
import { CheckIcon } from "@/components/ui/icons";

type Props = { initial: ProfileRow; timeZones: string[]; email: string | null };

type ChoiceProps = { legend: string; name: string; value: string; describedBy: string; options: { value: string; label: string }[] };

/**
 * Two or three options as a row of pills, real radio buttons with the same field name a select had, so the form posts the same values
 * and works without script. The chosen one is filled navy and carries a check, so colour is never the only sign. The radio itself is
 * hidden from sight but stays in the page, so the arrow keys and the screen reader work, and the pill shows the focus ring. Surface on navy 15 to 1.
 */
function Choice({ legend, name, value, describedBy, options }: ChoiceProps) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className={`${labelClass} mb-2`}>{legend}</legend>
      <div className="inline-flex max-w-full flex-wrap gap-1 self-start rounded-full border border-gray/25 bg-surface p-1">
        {options.map((option) => (
          <label
            key={option.value}
            className="relative flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-full px-5 text-base font-semibold text-navy has-checked:bg-navy has-checked:text-surface has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-royal">
            <input type="radio" name={name} value={option.value} defaultChecked={option.value === value} autoComplete="off" aria-describedby={describedBy} className="peer sr-only min-h-11 text-base" />
            <CheckIcon className="hidden size-4 peer-checked:block" />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * The profile and the preferences of the signed in person, in one form and one save: the name, the language, the units, the time zone and
 * the switch that hides the weight. It draws two white cards and the one filled button of the page. The fields and the action are the
 * ones of the old settings screen, only the look changed. The email is shown here and changed in the security card, with its own form.
 */
export function ProfileForm({ initial, timeZones, email }: Props) {
  const t = useTranslations("Settings");
  const account = useTranslations("Account");
  // The language radio starts on the language of the address, not the stored one: switching the language in the menu and then saving must not send the person back
  const urlLocale = useLocale();
  const [state, formAction, pending] = useActionState<ProfileState, FormData>(saveProfileAction, {});
  const statusId = useId();
  const hideWeightHelpId = useId();

  return (
    <form action={formAction} className="flex flex-col gap-8" noValidate>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <AccountCard id="profile" title={account("profileTitle")}>
          <Field label={t("displayName")} describedBy={statusId} error={state.error === "invalid_input" ? t("errors.invalid_input") : undefined}>
            {(control) => <input {...control} name="displayName" type="text" defaultValue={initial.display_name ?? ""} maxLength={60} autoComplete="nickname" className={inputClass} />}
          </Field>
          {email ? (
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 border-b border-gray/25 pb-4">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className={accountRowLabelClass}>{account("emailLabel")}</span>
                <span className="text-base font-medium break-all text-ink">{email}</span>
              </div>
              <a href="#change-email" className="inline-flex min-h-11 items-center font-semibold text-royal">
                {account("changeEmailLink")}
              </a>
            </div>
          ) : null}
        </AccountCard>

        <AccountCard id="settings" title={account("preferencesTitle")}>
          <Choice
            legend={t("weightUnit")}
            name="weightUnit"
            value={initial.weight_unit}
            describedBy={statusId}
            options={[
              { value: "kg", label: t("unitShort.kg") },
              { value: "lb", label: t("unitShort.lb") },
            ]}
          />
          <Choice
            legend={t("distanceUnit")}
            name="distanceUnit"
            value={initial.distance_unit}
            describedBy={statusId}
            options={[
              { value: "km", label: t("unitShort.km") },
              { value: "mi", label: t("unitShort.mi") },
            ]}
          />
          <Choice
            legend={t("language")}
            name="locale"
            value={urlLocale}
            describedBy={statusId}
            options={[
              { value: "es", label: t("languages.es") },
              { value: "en", label: t("languages.en") },
            ]}
          />
          <Field label={t("timeZone")} help={t("timeZoneHelp")} describedBy={statusId}>
            {(control) => (
              <select {...control} name="timeZone" defaultValue={initial.timezone} className={selectClass}>
                {timeZones.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </select>
            )}
          </Field>

          <div className="flex flex-col gap-2 border-t border-gray/25 pt-5">
            <label className="group flex min-h-11 items-center gap-3 text-base font-semibold text-ink">
              <input type="checkbox" name="hideWeight" defaultChecked={initial.hide_weight} autoComplete="off" aria-describedby={hideWeightHelpId} className="peer sr-only min-h-11 text-base" />
              <span
                aria-hidden="true"
                className="relative h-8 w-14 shrink-0 rounded-full border-2 border-gray bg-surface group-has-checked:border-royal group-has-checked:bg-royal group-has-focus-visible:outline-2 group-has-focus-visible:outline-offset-2 group-has-focus-visible:outline-royal">
                <span className="absolute top-0.5 left-0.5 flex size-6 items-center justify-center rounded-full bg-gray text-surface group-has-checked:translate-x-6 group-has-checked:bg-surface group-has-checked:text-royal">
                  <CheckIcon className="hidden size-4 group-has-checked:block" />
                </span>
              </span>
              <span>{t("hideWeight")}</span>
            </label>
            <p id={hideWeightHelpId} className={helpClass}>
              {t("hideWeightHelp")}
            </p>
          </div>
        </AccountCard>
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <p className={helpClass}>{account("savedTogether")}</p>
          <div id={statusId} aria-live="polite" className="min-h-5">
            {state.error && state.error !== "invalid_input" ? <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage> : null}
          </div>
        </div>
        <Button type="submit" disabled={pending} className="disabled:opacity-60 max-sm:w-full">
          {t("save")}
        </Button>
      </div>
    </form>
  );
}
