"use client";

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { changeEmailAction, updatePasswordAction, type EmailState, type PasswordState } from "@/app/actions/account";

const input = "min-h-11 rounded border border-neutral-500 px-3 py-2 text-base";
const button = "min-h-11 rounded bg-neutral-900 px-4 py-2 text-white disabled:opacity-60";

/**
 * `askCurrent` only decides what is shown. The server decides again from the verified session, so removing the field
 * from the page changes nothing: without the current password a normal session cannot change its password.
 */
export function PasswordForm({ askCurrent }: { askCurrent: boolean }) {
  const t = useTranslations("Account");
  const [state, formAction, pending] = useActionState<PasswordState, FormData>(updatePasswordAction, {});
  const hintId = useId();
  const statusId = useId();

  return (
    <form action={formAction} className="flex flex-col gap-3" noValidate>
      {askCurrent ? (
        <label className="flex flex-col gap-1 text-sm">
          <span>{t("currentPassword")}</span>
          <input
            name="currentPassword"
            type="password"
            required
            autoComplete="current-password"
            maxLength={PASSWORD_MAX_LENGTH}
            aria-describedby={statusId}
            aria-invalid={state.error === "wrong_password" ? true : undefined}
            className={input}
          />
        </label>
      ) : null}
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("newPassword")}</span>
        <input
          name="password"
          type="password"
          required
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          maxLength={PASSWORD_MAX_LENGTH}
          aria-describedby={`${hintId} ${statusId}`}
          aria-invalid={state.error ? true : undefined}
          className={input}
        />
        <span id={hintId} className="text-xs text-neutral-500">
          {t("passwordHint", { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH })}
        </span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("confirmPassword")}</span>
        <input
          name="confirm"
          type="password"
          required
          autoComplete="new-password"
          maxLength={PASSWORD_MAX_LENGTH}
          aria-describedby={statusId}
          aria-invalid={state.error ? true : undefined}
          className={input}
        />
      </label>
      <div id={statusId} aria-live="polite" className="min-h-5 text-sm">
        {state.error ? <p className="text-red-700">{t(`passwordErrors.${state.error}`, { minutes: state.retryMinutes ?? 30 })}</p> : null}
        {state.saved ? <p className="text-green-800">{t(state.othersOpen ? "passwordSavedOthersOpen" : "passwordSaved")}</p> : null}
      </div>
      <button type="submit" disabled={pending} className={button}>
        {t("changePassword")}
      </button>
    </form>
  );
}

export function EmailForm({ current }: { current: string | null }) {
  const t = useTranslations("Account");
  const [state, formAction, pending] = useActionState<EmailState, FormData>(changeEmailAction, {});
  const statusId = useId();

  return (
    <form action={formAction} className="flex flex-col gap-3" noValidate>
      {current ? (
        <p className="text-sm text-neutral-600">
          {t("currentEmail")}: <span className="font-medium">{current}</span>
        </p>
      ) : null}
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("newEmail")}</span>
        <input
          name="email"
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          maxLength={254}
          aria-describedby={statusId}
          aria-invalid={state.error === "invalid_input" ? true : undefined}
          className={input}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("currentPassword")}</span>
        <input
          name="currentPassword"
          type="password"
          required
          autoComplete="current-password"
          maxLength={PASSWORD_MAX_LENGTH}
          aria-describedby={statusId}
          aria-invalid={state.error === "wrong_password" ? true : undefined}
          className={input}
        />
      </label>
      <div id={statusId} aria-live="polite" className="min-h-5 text-sm">
        {state.error ? <p className="text-red-700">{t(`emailErrors.${state.error}`, { minutes: state.retryMinutes ?? 30 })}</p> : null}
        {state.notice ? <p className="text-green-800">{t(`notices.${state.notice}`)}</p> : null}
      </div>
      <button type="submit" disabled={pending} className={button}>
        {t("changeEmail")}
      </button>
    </form>
  );
}
