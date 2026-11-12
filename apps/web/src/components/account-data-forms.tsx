"use client";

import { CAPTCHA_FIELD, captchaTokenSchema, erasePhrase, PASSWORD_MAX_LENGTH } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useRef, useState } from "react";
import { eraseAccountAction, type EraseState } from "@/app/actions/account";
import { CaptchaField, withCaptcha } from "@/components/captcha-field";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, helpClass, inputClass } from "@/components/ui/field";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { isCaptchaEnabled } from "@/lib/captcha";
import { exportErrorSchema, exportPath, fileNameFrom, type ExportError } from "@/lib/account-export";


type ExportState = { status: "idle" | "working" | "done" } | { status: "error"; error: ExportError; retryMinutes?: number | undefined };

/**
 * Downloads a copy of the data. The form is a post with the guarded submit: before the page is hydrated the button is
 * disabled and nothing can be sent. The file comes from a route that checks the password, the allowance of three an hour
 * and the session. The contents only live in the memory of this page until the browser saves them, nothing is stored.
 */
export function ExportForm() {
  const t = useTranslations("Account");
  const locale = useLocale();
  const statusId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<ExportState>({ status: "idle" });
  // A ref, not state: two clicks in the same moment both see the same render, the ref is set at once. Each export counts
  // for the allowance of three an hour, so a double click must not send two
  const sending = useRef(false);

  async function send(data: FormData) {
    if (sending.current) return;
    // With the CAPTCHA on the check must be done: the route would refuse the sign in, and the allowance of three would not be spent
    if (isCaptchaEnabled() && !captchaTokenSchema.safeParse(data.get(CAPTCHA_FIELD)).success) {
      setState({ status: "error", error: "captcha_required" });
      return;
    }
    sending.current = true;
    setState({ status: "working" });
    try {
      const response = await fetch(exportPath(locale), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ currentPassword: String(data.get("currentPassword") ?? ""), [CAPTCHA_FIELD]: String(data.get(CAPTCHA_FIELD) ?? "") }),
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) {
        const failure = exportErrorSchema.safeParse(await response.json().catch(() => null));
        setState(failure.success ? { status: "error", ...failure.data } : { status: "error", error: "failed" });
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileNameFrom(response.headers.get("content-disposition"));
      document.body.append(link);
      link.click();
      link.remove();
      // Give the browser a moment to start the save, then let go of the memory
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      formRef.current?.reset();
      setState({ status: "done" });
    } catch {
      setState({ status: "error", error: "unavailable" });
    } finally {
      sending.current = false;
    }
  }

  const guard = useGuardedSubmit((data) => void send(data));
  const working = state.status === "working";

  return (
    <form ref={formRef} method="post" onSubmit={guard.onSubmit} className="flex flex-col gap-5" noValidate>
      <p className={helpClass}>{t("exportHelp")}</p>
      <Field
        label={t("currentPassword")}
        describedBy={statusId}
        error={state.status === "error" && (state.error === "wrong_password" || state.error === "invalid_input") ? t(`exportErrors.${state.error}`, { minutes: state.retryMinutes ?? 30 }) : undefined}>
        {(control) => <input {...control} name="currentPassword" type="password" required autoComplete="current-password" maxLength={PASSWORD_MAX_LENGTH} className={inputClass} />}
      </Field>
      <CaptchaField resetKey={state} />
      <div id={statusId} role="status" aria-live="polite" className="min-h-5">
        {working ? <p className="text-sm text-gray">{t("exportWorking")}</p> : null}
        {state.status === "error" && state.error !== "wrong_password" && state.error !== "invalid_input" ? <FormMessage tone="error">{t(`exportErrors.${state.error}`, { minutes: state.retryMinutes ?? 30 })}</FormMessage> : null}
        {state.status === "done" ? <FormMessage tone="success">{t("exportDone")}</FormMessage> : null}
      </div>
      <Button type="submit" variant="secondary" disabled={working || !guard.ready} className="self-start disabled:opacity-60 max-sm:w-full">
        {t("exportButton")}
      </Button>
    </form>
  );
}

/**
 * The danger zone: erase the account for good. The person types the phrase of their language and the current password,
 * the server checks both again. A post with the guarded submit, so a double click or a submit before hydration sends
 * nothing, and the database takes a second call as a no op. On success the server redirects to a page that says it is done.
 */
// Wrapped once, so the action keeps the same identity. With the CAPTCHA off this is the action itself
const eraseAccount = withCaptcha(eraseAccountAction);

export function EraseForm() {
  const t = useTranslations("Account");
  const locale = useLocale();
  const phrase = erasePhrase(locale);
  const [state, formAction, pending] = useActionState<EraseState, FormData>(eraseAccount, {});
  const guard = useGuardedSubmit(formAction);
  const statusId = useId();
  const listId = useId();

  return (
    <form method="post" onSubmit={guard.onSubmit} className="flex flex-col gap-5" noValidate aria-describedby={listId}>
      <div id={listId} className="flex flex-col gap-3 text-base text-ink">
        <p className="font-semibold text-danger">{t("deleteWarning")}</p>
        <p className="font-semibold">{t("deleteWhatTitle")}</p>
        <ul className="list-disc pl-5 text-gray">
          <li>{t("deleteWhat1")}</li>
          <li>{t("deleteWhat2")}</li>
          <li>{t("deleteWhat3")}</li>
          <li>{t("deleteWhat4")}</li>
          <li>{t("deleteWhat5")}</li>
        </ul>
        <p>{t("deleteExportFirst")}</p>
      </div>
      <Field
        label={t("deleteConfirmLabel", { phrase })}
        help={t("deleteConfirmHint")}
        describedBy={statusId}
        error={state.error === "wrong_confirmation" || state.error === "invalid_input" ? t(`deleteErrors.${state.error}`, { minutes: state.retryMinutes ?? 30 }) : undefined}>
        {(control) => (
          <input {...control} name="confirmation" type="text" required autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={100} className={inputClass} />
        )}
      </Field>
      <Field label={t("currentPassword")} describedBy={statusId} error={state.error === "wrong_password" ? t("deleteErrors.wrong_password", { minutes: state.retryMinutes ?? 30 }) : undefined}>
        {(control) => <input {...control} name="currentPassword" type="password" required autoComplete="current-password" maxLength={PASSWORD_MAX_LENGTH} className={inputClass} />}
      </Field>
      <CaptchaField resetKey={state} />
      <div id={statusId} role="status" aria-live="polite" className="min-h-5">
        {pending ? <p className="text-sm text-gray">{t("deleteWorking")}</p> : null}
        {state.error && state.error !== "wrong_confirmation" && state.error !== "invalid_input" && state.error !== "wrong_password" ? (
          <FormMessage tone="error">{t(`deleteErrors.${state.error}`, { minutes: state.retryMinutes ?? 30 })}</FormMessage>
        ) : null}
      </div>
      <Button type="submit" variant="danger" disabled={pending || !guard.ready} className="self-start disabled:opacity-60 max-sm:w-full">
        {t("deleteButton")}
      </Button>
    </form>
  );
}
