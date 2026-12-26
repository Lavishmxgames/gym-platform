"use client";

import { TOTP_CODE_LENGTH } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { signOutAction } from "@/app/actions/auth";
import { verifySecondFactorAction, type SecondFactorState } from "@/app/actions/second-factor";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, helpClass, inputClass } from "@/components/ui/field";

/**
 * The second step of sign in: the code of the authenticator app. `next` is only a hint of where to go, the server believes it only inside the
 * app. With more than one factor the server uses the first verified one, any of them has the same power. The way out for someone who cannot
 * give a code is to sign out, and the text says the owner of the project is the one who can remove a lost factor (docs/mfa.md).
 */
export function SecondFactorForm({ next }: { next: string }) {
  const t = useTranslations("SecondFactor");
  const [state, formAction, pending] = useActionState<SecondFactorState, FormData>(verifySecondFactorAction, {});
  const statusId = useId();

  return (
    <div className="flex flex-col gap-5">
      <p className="text-base text-ink">{t("intro")}</p>
      <form action={formAction} className="flex flex-col gap-5" noValidate>
        <input type="hidden" name="next" value={next} />
        <Field label={t("codeLabel")} describedBy={statusId} error={state.error === "invalid_code" || state.error === "invalid_input" ? t(`errors.${state.error}`) : undefined}>
          {(control) => <input {...control} name="code" type="text" required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={TOTP_CODE_LENGTH + 4} className={inputClass} />}
        </Field>
        <div id={statusId} role="status" aria-live="polite" className="min-h-5">
          {pending ? <p className="text-sm text-gray">{t("working")}</p> : null}
          {state.error && state.error !== "invalid_code" && state.error !== "invalid_input" ? <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage> : null}
        </div>
        <Button type="submit" disabled={pending} className="disabled:opacity-60 max-sm:w-full">
          {t("submit")}
        </Button>
      </form>
      <p className={helpClass}>{t("lost")}</p>
      <form action={signOutAction}>
        <Button type="submit" variant="secondary" className="max-sm:w-full">
          {t("signOut")}
        </Button>
      </form>
    </div>
  );
}
