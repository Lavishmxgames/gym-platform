"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { signOutEverywhereAction, type SignOutEverywhereState } from "@/app/actions/sign-out-everywhere";
import { Button } from "@/components/ui/button";
import { FormMessage, helpClass } from "@/components/ui/field";
import { useGuardedSubmit } from "@/components/use-guarded-submit";

// The outline button of the account page (same classes as the secondary Button), written here because the two need a ref for the focus
const outline = "inline-flex min-h-11 items-center justify-center rounded-full border-2 border-royal px-6 text-center font-semibold text-royal transition-colors hover:bg-royal hover:text-surface";

/**
 * "Sign out on all devices" in the security card (issue 196). The first button only opens the explanation, nothing is sent. The second
 * one, inside the explanation, posts to the server action, which checks the consent and the session again. On success the server
 * redirects to the login page, so this component never shows a "done" state of its own: the person is not told they are signed out
 * until they are. A failure keeps the form open and says plainly that the other devices may still be open. Outline buttons, 44 px.
 */
export function SignOutEverywhere() {
  const t = useTranslations("Account");
  const [state, formAction, pending] = useActionState<SignOutEverywhereState, FormData>(signOutEverywhereAction, {});
  const guard = useGuardedSubmit(formAction);
  const [asking, setAsking] = useState(false);
  const statusId = useId();
  const titleId = useId();
  const openRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);

  // The safe choice gets the focus when the question opens, and the opener gets it back when it closes
  useEffect(() => {
    if (asking) cancelRef.current?.focus();
    else if (wasAsking.current) openRef.current?.focus();
    wasAsking.current = asking;
  }, [asking]);

  return (
    <div className="flex flex-col gap-3 border-t border-gray/25 pt-5">
      <h3 id={titleId} className="text-card font-semibold tracking-tight text-ink">
        {t("signOutAllTitle")}
      </h3>
      <p className={helpClass}>{t("signOutAllHelp")}</p>
      {asking ? (
        <form method="post" onSubmit={guard.onSubmit} noValidate aria-labelledby={titleId} aria-describedby={statusId} className="flex flex-col gap-4 rounded-2xl border border-gray/25 bg-surface p-4">
          <p className="text-base text-ink">{t("signOutAllConfirm")}</p>
          <p className="text-base text-gray">{t("signOutAllLimit")}</p>
          <div id={statusId} role="status" aria-live="polite" className="min-h-5">
            {pending ? <p className="text-sm text-gray">{t("signOutAllWorking")}</p> : null}
            {state.error ? <FormMessage tone="error">{t(`signOutAllErrors.${state.error}`)}</FormMessage> : null}
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button type="submit" variant="danger" disabled={pending || !guard.ready} className="disabled:opacity-60 max-sm:w-full">
              {t("signOutAllYes")}
            </Button>
            <button ref={cancelRef} type="button" disabled={pending} onClick={() => setAsking(false)} className={`${outline} disabled:opacity-60 max-sm:w-full`}>
              {t("signOutAllCancel")}
            </button>
          </div>
        </form>
      ) : (
        <button ref={openRef} type="button" onClick={() => setAsking(true)} className={`${outline} self-start max-sm:w-full`}>
          {t("signOutAllButton")}
        </button>
      )}
    </div>
  );
}
