"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { removeFactorAction, type RemoveState } from "@/app/actions/two-factor";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { summaryTextButtonClass } from "@/components/ui/text-link";

/**
 * Removes one authenticator app, with a question first (a native `details`, so the first tap sends nothing). The only form is the Yes. The server
 * needs aal2 to remove a verified factor and keeps one for coach and admin, and says so with a fixed message. On success the server redirects.
 */
export function RemoveFactor({ factorId, name }: { factorId: string; name: string }) {
  const t = useTranslations("TwoFactor");
  const [state, formAction, pending] = useActionState<RemoveState, FormData>(removeFactorAction, {});
  const statusId = useId();

  return (
    <details className="group flex flex-col items-end gap-2">
      <summary className={summaryTextButtonClass}>
        <span className="group-open:hidden">
          <span aria-hidden="true">{t("remove")}</span>
          <span className="sr-only">{t("removeName", { name })}</span>
        </span>
        <span className="hidden group-open:inline">{t("removeCancel")}</span>
      </summary>
      <form action={formAction} className="flex flex-col items-end gap-3" aria-describedby={statusId}>
        <p className="max-w-prose text-base text-ink">{t("removeQuestion")}</p>
        <input type="hidden" name="factorId" value={factorId} />
        <div id={statusId} role="status" aria-live="polite" className="min-h-5">
          {pending ? <p className="text-sm text-gray">{t("removing")}</p> : null}
          {state.error ? <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage> : null}
        </div>
        <Button type="submit" variant="danger" disabled={pending} className="disabled:opacity-60">
          {t("removeYes")}
        </Button>
      </form>
    </details>
  );
}
