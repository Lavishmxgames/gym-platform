"use client";

import { FACTOR_LABEL_MAX, TOTP_CODE_LENGTH } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { confirmEnrollmentAction, startEnrollmentAction, type ConfirmState, type EnrollState } from "@/app/actions/two-factor";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, helpClass, inputClass } from "@/components/ui/field";

/**
 * Turns an authenticator app on (issue 130, ADR 0041). Two steps, each one a server action, because the browser has no Supabase client:
 *   1. a name for the phone (optional) and a button. The server asks Supabase for a TOTP factor and sends back the QR image and the text
 *      secret. The factor is not active yet
 *   2. the QR, the secret and one field for the six digit code. The server verifies it, the factor becomes active, the session becomes aal2
 *      and the server redirects back to the page, which then lists the factor. A wrong code keeps this step open
 * The QR is an SVG data URL in an image tag: a picture, never run as a script (the CSP allows data: for images only). Nothing here is logged or
 * stored in the browser: the secret lives in the state of this component until the page is left.
 */
export function TwoFactorEnroll() {
  const t = useTranslations("TwoFactor");
  const [start, startAction, starting] = useActionState<EnrollState, FormData>(startEnrollmentAction, {});
  const [confirm, confirmAction, confirming] = useActionState<ConfirmState, FormData>(confirmEnrollmentAction, {});
  const startStatus = useId();
  const confirmStatus = useId();

  if (start.step === "scan") {
    return (
      <form action={confirmAction} className="flex flex-col gap-5" noValidate aria-labelledby="two-factor-scan-title">
        <h3 id="two-factor-scan-title" className="text-card font-semibold tracking-tight text-ink">
          {t("scanTitle")}
        </h3>
        <p className="text-base text-ink">{t("scanHelp")}</p>
        {start.qr ? (
          <img src={start.qr} alt={t("qrAlt")} width={200} height={200} className="size-50 self-start rounded-2xl border border-gray/25 bg-white p-2" />
        ) : null}
        <div className="flex flex-col gap-1">
          <span className={helpClass}>{t("secretLabel")}</span>
          <code className="select-all break-all rounded-xl border border-gray/25 bg-surface px-3 py-2 text-base text-ink">{start.secret}</code>
        </div>
        <input type="hidden" name="factorId" value={start.factorId} />
        <Field label={t("codeLabel")} help={t("codeHelp")} describedBy={confirmStatus} error={confirm.error === "invalid_code" ? t("errors.invalid_code") : undefined}>
          {(control) => <input {...control} name="code" type="text" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={TOTP_CODE_LENGTH + 4} className={inputClass} />}
        </Field>
        <div id={confirmStatus} role="status" aria-live="polite" className="min-h-5">
          {confirming ? <p className="text-sm text-gray">{t("confirming")}</p> : null}
          {confirm.error && confirm.error !== "invalid_code" ? <FormMessage tone="error">{t(`errors.${confirm.error}`)}</FormMessage> : null}
        </div>
        <Button type="submit" disabled={confirming} className="self-start disabled:opacity-60 max-sm:w-full">
          {t("confirm")}
        </Button>
      </form>
    );
  }

  return (
    <form action={startAction} className="flex flex-col gap-5" noValidate>
      <Field label={t("labelLabel")} help={t("labelHelp")} describedBy={startStatus} error={start.error === "name_taken" ? t("errors.name_taken") : undefined}>
        {(control) => <input {...control} name="label" type="text" autoComplete="off" maxLength={FACTOR_LABEL_MAX} className={inputClass} />}
      </Field>
      <div id={startStatus} role="status" aria-live="polite" className="min-h-5">
        {starting ? <p className="text-sm text-gray">{t("starting")}</p> : null}
        {start.error && start.error !== "name_taken" ? <FormMessage tone="error">{t(`errors.${start.error}`)}</FormMessage> : null}
      </div>
      <Button type="submit" variant="secondary" disabled={starting} className="self-start disabled:opacity-60 max-sm:w-full">
        {t("start")}
      </Button>
    </form>
  );
}
