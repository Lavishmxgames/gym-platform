"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { copyMenuLineToLogAction, type CopyState } from "@/app/actions/nutrition-menus";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { useGuardedSubmit } from "@/components/use-guarded-submit";

/**
 * "Copy to the log" for one line of the menu of the day. It sends the id of the line and the day, by POST from a handler once React hydrates (a native
 * submit would be a GET with data in the address). The server reads the line itself, so nothing about its amount or numbers comes from here. The menu is
 * not changed. A refusal is a neutral sentence next to the button, never red, and the button waits while it is sent so a double tap adds one entry
 */
export function CopyToLogButton({ lineId, day, name }: { lineId: string; day: string; name: string }) {
  const t = useTranslations("Nutrition.menuDay");
  const errors = useTranslations("Nutrition.errors");
  const [state, copy, pending] = useActionState<CopyState, FormData>(copyMenuLineToLogAction, {});
  const guard = useGuardedSubmit(copy);
  const message = state.error ? (state.error === "limit_reached" ? errors("limit_log") : errors(state.error)) : null;
  return (
    <form method="post" onSubmit={guard.onSubmit} className="flex flex-col items-start gap-2">
      <input type="hidden" name="lineId" value={lineId} />
      <input type="hidden" name="day" value={day} />
      <Button type="submit" variant="secondary" disabled={pending || !guard.ready} aria-label={t("copyAria", { name })}>
        {t("copy")}
      </Button>
      <div aria-live="polite">{message ? <FormMessage tone="neutral" role="alert" size="base">{message}</FormMessage> : null}</div>
    </form>
  );
}
