"use client";

import { PRIVACY_CONSENT_FIELD } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef } from "react";
import { recordConsentAction, type ConsentActionState } from "@/app/actions/consent";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { Link } from "@/i18n/navigation";

/**
 * The consent of an account that has none (issue 176, ADR 0021): ONE required checkbox with the same wording as the sign up (Auth.consentLabel)
 * and ONE filled button. A post with the guarded submit, so before hydration nothing can be sent and nothing ever goes into the address.
 * The server checks the box again and records it, this form decides nothing.
 */
export function ConsentForm() {
  const t = useTranslations("Consent");
  const auth = useTranslations("Auth");
  const [state, formAction, pending] = useActionState<ConsentActionState, FormData>(recordConsentAction, {});
  const guard = useGuardedSubmit(formAction);
  const statusId = useId();
  const box = useRef<HTMLInputElement>(null);

  // The box is what is missing, so the keyboard goes back to it when the server says so (and a screen reader reads the message through aria-describedby)
  useEffect(() => {
    if (state.error === "consent_required") box.current?.focus();
  }, [state]);

  return (
    <form method="post" onSubmit={guard.onSubmit} className="flex flex-col gap-5" noValidate>
      <label className="flex items-start gap-3 text-base">
        <input
          ref={box}
          name={PRIVACY_CONSENT_FIELD}
          type="checkbox"
          required
          autoComplete="off"
          aria-describedby={statusId}
          aria-invalid={state.error === "consent_required" ? true : undefined}
          className="h-11 w-11 shrink-0 text-base accent-royal"
        />
        <span className="pt-2.5">
          {auth.rich("consentLabel", {
            link: (chunks) => (
              <Link href="/privacy" target="_blank" rel="noopener" className="inline-flex min-h-11 items-center font-semibold">
                {chunks}
                <span className="sr-only"> ({auth("consentNewTab")})</span>
              </Link>
            ),
          })}
        </span>
      </label>

      <div id={statusId} role="status" aria-live="polite" className="min-h-5">
        {state.error ? <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage> : null}
      </div>

      <Button type="submit" size="lg" disabled={pending || !guard.ready} className="w-full disabled:opacity-60 sm:w-auto sm:self-start">
        {t("submit")}
      </Button>
    </form>
  );
}
