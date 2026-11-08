"use client";

import { erasePhrase, PASSWORD_MAX_LENGTH } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useRef, useState } from "react";
import { eraseAccountAction, type EraseState } from "@/app/actions/account";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { exportErrorSchema, exportPath, fileNameFrom, type ExportError } from "@/lib/account-export";

const input = "min-h-11 rounded border border-neutral-500 px-3 py-2 text-base";
const button = "min-h-11 rounded bg-neutral-900 px-4 py-2 text-white disabled:opacity-60";
const dangerButton = "min-h-11 rounded bg-red-800 px-4 py-2 text-white disabled:opacity-60";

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
    sending.current = true;
    setState({ status: "working" });
    try {
      const response = await fetch(exportPath(locale), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ currentPassword: String(data.get("currentPassword") ?? "") }),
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
    <form ref={formRef} method="post" onSubmit={guard.onSubmit} className="flex flex-col gap-3" noValidate>
      <p className="text-xs text-neutral-600">{t("exportHelp")}</p>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("currentPassword")}</span>
        <input
          name="currentPassword"
          type="password"
          required
          autoComplete="current-password"
          maxLength={PASSWORD_MAX_LENGTH}
          aria-describedby={statusId}
          aria-invalid={state.status === "error" && (state.error === "wrong_password" || state.error === "invalid_input") ? true : undefined}
          className={input}
        />
      </label>
      <div id={statusId} role="status" aria-live="polite" className="min-h-5 text-sm">
        {working ? <p>{t("exportWorking")}</p> : null}
        {state.status === "error" ? <p className="text-red-800">{t(`exportErrors.${state.error}`, { minutes: state.retryMinutes ?? 30 })}</p> : null}
        {state.status === "done" ? <p className="text-green-800">{t("exportDone")}</p> : null}
      </div>
      <button type="submit" disabled={working || !guard.ready} className={button}>
        {t("exportButton")}
      </button>
    </form>
  );
}

/**
 * The danger zone: erase the account for good. The person types the phrase of their language and the current password,
 * the server checks both again. A post with the guarded submit, so a double click or a submit before hydration sends
 * nothing, and the database takes a second call as a no op. On success the server redirects to a page that says it is done.
 */
export function EraseForm() {
  const t = useTranslations("Account");
  const locale = useLocale();
  const phrase = erasePhrase(locale);
  const [state, formAction, pending] = useActionState<EraseState, FormData>(eraseAccountAction, {});
  const guard = useGuardedSubmit(formAction);
  const hintId = useId();
  const statusId = useId();
  const listId = useId();

  return (
    <form method="post" onSubmit={guard.onSubmit} className="flex flex-col gap-3" noValidate aria-describedby={listId}>
      <div id={listId} className="flex flex-col gap-2 text-sm">
        <p className="font-medium text-red-800">{t("deleteWarning")}</p>
        <p className="font-medium">{t("deleteWhatTitle")}</p>
        <ul className="list-disc pl-5 text-neutral-700">
          <li>{t("deleteWhat1")}</li>
          <li>{t("deleteWhat2")}</li>
          <li>{t("deleteWhat3")}</li>
          <li>{t("deleteWhat4")}</li>
          <li>{t("deleteWhat5")}</li>
        </ul>
        <p>{t("deleteExportFirst")}</p>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("deleteConfirmLabel", { phrase })}</span>
        <input
          name="confirmation"
          type="text"
          required
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={100}
          aria-describedby={`${hintId} ${statusId}`}
          aria-invalid={state.error === "wrong_confirmation" || state.error === "invalid_input" ? true : undefined}
          className={input}
        />
        <span id={hintId} className="text-xs text-neutral-600">
          {t("deleteConfirmHint")}
        </span>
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
      <div id={statusId} role="status" aria-live="polite" className="min-h-5 text-sm">
        {pending ? <p>{t("deleteWorking")}</p> : null}
        {state.error ? <p className="text-red-800">{t(`deleteErrors.${state.error}`, { minutes: state.retryMinutes ?? 30 })}</p> : null}
      </div>
      <button type="submit" disabled={pending || !guard.ready} className={dangerButton}>
        {t("deleteButton")}
      </button>
    </form>
  );
}
