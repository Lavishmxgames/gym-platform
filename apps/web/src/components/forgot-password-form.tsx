"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { CaptchaField, withCaptcha } from "@/components/captcha-field";
import { Button } from "@/components/ui/button";
import { requestPasswordResetAction, type AuthState } from "@/app/actions/auth";

// Fields: 52 px tall, a 1.5 px gray border (6.97 to 1 on stone, 8.15 to 1 on surface), 16 px text. The royal focus ring comes from globals.css
const inputClass = "min-h-13 w-full rounded-[14px] border-[1.5px] border-gray bg-surface px-4 text-base text-ink";
const labelClass = "flex flex-col gap-2";
const labelText = "text-[15px] font-semibold";

// Wrapped once, so the action keeps the same identity. With the CAPTCHA off this is the action itself
const action = withCaptcha(requestPasswordResetAction);

export function ForgotPasswordForm() {
  const t = useTranslations("Auth");
  const [state, formAction, pending] = useActionState<AuthState, FormData>(action, {});
  const statusId = useId();

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <label className={labelClass}>
        <span className={labelText}>{t("email")}</span>
        <input
          name="email"
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          maxLength={254}
          aria-describedby={statusId}
          aria-invalid={state.error === "invalid_input" ? true : undefined}
          className={inputClass}
        />
      </label>

      <CaptchaField resetKey={state} />

      <div id={statusId} aria-live="polite" className="min-h-5 text-base">
        {state.error ? <p className="text-red-800">{t(`errors.${state.error}`)}</p> : null}
        {state.notice ? <p className="text-green-800">{t(`notices.${state.notice}`)}</p> : null}
      </div>

      <Button type="submit" size="lg" disabled={pending} className="w-full disabled:opacity-60">
        {t("forgotSubmit")}
      </Button>
    </form>
  );
}
