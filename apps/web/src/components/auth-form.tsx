"use client";

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { signInAction, signUpAction, type AuthState } from "@/app/actions/auth";

type Props = { mode: "login" | "signup" };

export function AuthForm({ mode }: Props) {
  const t = useTranslations("Auth");
  const action = mode === "login" ? signInAction : signUpAction;
  const [state, formAction, pending] = useActionState<AuthState, FormData>(action, {});
  const statusId = useId();
  const hintId = useId();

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

      <label className="flex flex-col gap-1 text-sm">
        <span>{t("password")}</span>
        <input
          name="password"
          type="password"
          required
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          minLength={mode === "signup" ? PASSWORD_MIN_LENGTH : undefined}
          maxLength={PASSWORD_MAX_LENGTH}
          aria-describedby={mode === "signup" ? `${hintId} ${statusId}` : statusId}
          aria-invalid={state.error ? true : undefined}
          className="min-h-11 rounded border border-neutral-500 px-3 py-2 text-base"
        />
        {mode === "signup" ? (
          <span id={hintId} className="text-xs text-neutral-500">
            {t("passwordHint", { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH })}
          </span>
        ) : null}
      </label>

      <div id={statusId} aria-live="polite" className="min-h-5 text-sm">
        {state.error ? <p className="text-red-700">{t(`errors.${state.error}`)}</p> : null}
        {state.notice ? <p className="text-green-800">{t(`notices.${state.notice}`)}</p> : null}
      </div>

      <button
        type="submit"
        disabled={pending}
        className="min-h-11 rounded bg-neutral-900 px-4 py-2 text-white disabled:opacity-60"
      >
        {mode === "login" ? t("loginSubmit") : t("signupSubmit")}
      </button>
    </form>
  );
}
