"use client";

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, PRIVACY_CONSENT_FIELD } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { signInAction, signUpAction, type AuthState } from "@/app/actions/auth";
import { CaptchaField, withCaptcha } from "@/components/captcha-field";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

type Props = { mode: "login" | "signup" };

// Wrapped once, so the action keeps the same identity. With the CAPTCHA off this is the action itself
const actions = { login: withCaptcha(signInAction), signup: withCaptcha(signUpAction) };

// Fields: 52 px tall, a 1.5 px gray border (6.97 to 1 on stone, 8.15 to 1 on surface), 16 px text. The royal focus ring comes from globals.css
const inputClass = "min-h-13 w-full rounded-[14px] border-[1.5px] border-gray bg-surface px-4 text-base text-ink";
const labelClass = "flex flex-col gap-2";
const labelText = "text-[15px] font-semibold";

export function AuthForm({ mode }: Props) {
  const t = useTranslations("Auth");
  const [state, formAction, pending] = useActionState<AuthState, FormData>(actions[mode], {});
  const statusId = useId();
  const hintId = useId();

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

      <label className={labelClass}>
        <span className={labelText}>{t("password")}</span>
        <input
          name="password"
          type="password"
          required
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          minLength={mode === "signup" ? PASSWORD_MIN_LENGTH : undefined}
          maxLength={PASSWORD_MAX_LENGTH}
          aria-describedby={mode === "signup" ? `${hintId} ${statusId}` : statusId}
          aria-invalid={state.error ? true : undefined}
          className={inputClass}
        />
        {mode === "signup" ? (
          <span id={hintId} className="text-sm font-normal text-gray">
            {t("passwordHint", { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH })}
          </span>
        ) : null}
      </label>

      {mode === "signup" ? (
        // A plain checkbox in a form that posts: it works without JavaScript, and the server checks it again
        <label className="flex items-start gap-3 text-base">
          <input
            name={PRIVACY_CONSENT_FIELD}
            type="checkbox"
            required
            autoComplete="off"
            aria-describedby={statusId}
            aria-invalid={state.error === "consent_required" ? true : undefined}
            className="h-11 w-11 shrink-0 text-base accent-royal"
          />
          <span className="pt-2.5">
            {t.rich("consentLabel", {
              link: (chunks) => (
                <Link href="/privacy" target="_blank" rel="noopener" className="inline-flex min-h-11 items-center font-semibold">
                  {chunks}
                  <span className="sr-only"> ({t("consentNewTab")})</span>
                </Link>
              ),
            })}
          </span>
        </label>
      ) : null}

      <CaptchaField resetKey={state} />

      <div id={statusId} aria-live="polite" className="min-h-5 text-base">
        {state.error ? (
          <p className="text-red-800">
            {state.error === "weak_password" && state.passwordIssue
              ? t(`passwordIssues.${state.passwordIssue}`, { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH })
              : t(`errors.${state.error}`)}
          </p>
        ) : null}
        {state.notice ? <p className="text-green-800">{t(`notices.${state.notice}`)}</p> : null}
      </div>

      <Button type="submit" size="lg" disabled={pending} className="w-full disabled:opacity-60">
        {mode === "login" ? t("loginSubmit") : t("signupSubmit")}
      </Button>
    </form>
  );
}
