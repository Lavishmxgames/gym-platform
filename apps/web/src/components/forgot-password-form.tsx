"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { requestPasswordResetAction, type AuthState } from "@/app/actions/auth";

export function ForgotPasswordForm() {
  const t = useTranslations("Auth");
  const [state, formAction, pending] = useActionState<AuthState, FormData>(requestPasswordResetAction, {});
  const statusId = useId();

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("email")}</span>
        <input
          name="email"
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          maxLength={254}
          aria-describedby={statusId}
          aria-invalid={state.error === "invalid_input" ? true : undefined}
          className="min-h-11 rounded border border-neutral-500 px-3 py-2 text-base"
        />
      </label>

      <div id={statusId} aria-live="polite" className="min-h-5 text-sm">
        {state.error ? <p className="text-red-800">{t(`errors.${state.error}`)}</p> : null}
        {state.notice ? <p className="text-green-800">{t(`notices.${state.notice}`)}</p> : null}
      </div>

      <button type="submit" disabled={pending} className="min-h-11 rounded bg-neutral-900 px-4 py-2 text-white disabled:opacity-60">
        {t("forgotSubmit")}
      </button>
    </form>
  );
}
