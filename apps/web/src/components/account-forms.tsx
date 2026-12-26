"use client";

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { changeEmailAction, updatePasswordAction, type EmailState, type PasswordState } from "@/app/actions/account";
import { CaptchaField, withCaptcha } from "@/components/captcha-field";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, inputClass } from "@/components/ui/field";

// Wrapped once, so the action keeps the same identity. With the CAPTCHA off this is the action itself.
// The password action is not wrapped: a session opened by a reset link proves nothing and needs no token, the server decides
const changeEmail = withCaptcha(changeEmailAction);

/**
 * `askCurrent` only decides what is shown. The server decides again from the verified session, so removing the field
 * from the page changes nothing: without the current password a normal session cannot change its password.
 * The submit is the outline button: the one filled button of the account page is the save of the profile (ADR 0014, ADR 0019).
 */
export function PasswordForm({ askCurrent }: { askCurrent: boolean }) {
  const t = useTranslations("Account");
  const [state, formAction, pending] = useActionState<PasswordState, FormData>(updatePasswordAction, {});
  const statusId = useId();
  // Errors about the new password sit under that field, the one about the current password under its own, the rest in the status region
  const onNew = state.error === "invalid_input" || state.error === "weak_password" || state.error === "same_password";

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      {askCurrent ? (
        <Field label={t("currentPassword")} describedBy={statusId} error={state.error === "wrong_password" ? t("passwordErrors.wrong_password", { minutes: state.retryMinutes ?? 30 }) : undefined}>
          {(control) => <input {...control} name="currentPassword" type="password" required autoComplete="current-password" maxLength={PASSWORD_MAX_LENGTH} className={inputClass} />}
        </Field>
      ) : null}
      <Field label={t("newPassword")} help={t("passwordHint", { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH })} describedBy={statusId} error={onNew && state.error ? (state.error === "weak_password" && state.passwordIssue ? t(`passwordIssues.${state.passwordIssue}`, { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH }) : t(`passwordErrors.${state.error}`, { minutes: 30 })) : undefined}>
        {(control) => <input {...control} name="password" type="password" required autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH} className={inputClass} />}
      </Field>
      <Field label={t("confirmPassword")} describedBy={statusId}>
        {(control) => <input {...control} name="confirm" type="password" required autoComplete="new-password" maxLength={PASSWORD_MAX_LENGTH} className={inputClass} />}
      </Field>
      {/* The current password is proven with a password sign in, which Supabase protects with the CAPTCHA when it is on */}
      {askCurrent ? <CaptchaField resetKey={state} /> : null}
      <div id={statusId} aria-live="polite" className="min-h-5">
        {state.error && state.error !== "wrong_password" && !onNew ? <FormMessage tone="error">{t(`passwordErrors.${state.error}`, { minutes: state.retryMinutes ?? 30 })}</FormMessage> : null}
        {state.saved ? <FormMessage tone="success">{t(state.othersOpen ? "passwordSavedOthersOpen" : "passwordSaved")}</FormMessage> : null}
      </div>
      <Button type="submit" variant="secondary" disabled={pending} className="self-start disabled:opacity-60 max-sm:w-full">
        {t("savePassword")}
      </Button>
    </form>
  );
}

export function EmailForm({ current }: { current: string | null }) {
  const t = useTranslations("Account");
  const [state, formAction, pending] = useActionState<EmailState, FormData>(changeEmail, {});
  const statusId = useId();

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      {current ? (
        <p className="text-sm text-gray">
          {t("currentEmail")}: <span className="font-medium break-all text-ink">{current}</span>
        </p>
      ) : null}
      <Field label={t("newEmail")} help={t("emailHelp")} describedBy={statusId} error={state.error === "invalid_input" ? t("emailErrors.invalid_input", { minutes: state.retryMinutes ?? 30 }) : undefined}>
        {(control) => <input {...control} name="email" type="email" required autoComplete="email" inputMode="email" maxLength={254} className={inputClass} />}
      </Field>
      <Field label={t("currentPassword")} describedBy={statusId} error={state.error === "wrong_password" ? t("emailErrors.wrong_password", { minutes: state.retryMinutes ?? 30 }) : undefined}>
        {(control) => <input {...control} name="currentPassword" type="password" required autoComplete="current-password" maxLength={PASSWORD_MAX_LENGTH} className={inputClass} />}
      </Field>
      <CaptchaField resetKey={state} />
      <div id={statusId} aria-live="polite" className="min-h-5">
        {state.error && state.error !== "invalid_input" && state.error !== "wrong_password" ? <FormMessage tone="error">{t(`emailErrors.${state.error}`, { minutes: state.retryMinutes ?? 30 })}</FormMessage> : null}
        {state.notice ? <FormMessage tone="success">{t(`notices.${state.notice}`)}</FormMessage> : null}
      </div>
      <Button type="submit" variant="secondary" disabled={pending} className="self-start disabled:opacity-60 max-sm:w-full">
        {t("saveEmail")}
      </Button>
    </form>
  );
}
