"use client";

import type { TargetVisibility } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { deleteTargetAction, updateTargetAction, type TargetsState } from "@/app/actions/nutrition-targets";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { summaryLinkClass } from "@/components/ui/text-link";
import { ValueFields } from "./value-fields";

type Props = {
  id: string;
  /** The row as a sentence for a screen reader: "Every day" or the weekday */
  rowLabel: string;
  dateLabel: string;
  /** Only a row that starts today or later can be edited (the update policy of the database). Every row can be removed */
  editable: boolean;
  visible: TargetVisibility;
  /** The visible values as typed text. A hidden value is not here because the page never read it */
  initial: Record<string, string>;
};

function EditRow({ id, visible, initial, onDone }: Pick<Props, "id" | "visible" | "initial"> & { onDone: () => void }) {
  const t = useTranslations("Nutrition");
  const errorText = useTranslations("Nutrition.errors");
  const [state, formAction, pending] = useActionState<TargetsState, FormData>(updateTargetAction, {});
  const [values, setValues] = useState(initial);
  const statusId = useId();
  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="targetId" value={id} />
      <ValueFields prefix="" visible={visible} values={values} onChange={(name, value) => setValues((current) => ({ ...current, [name]: value }))} errors={state.fieldErrors} />
      <div id={statusId} aria-live="polite" className="empty:hidden">
        {state.fieldErrors?.form ? <FormMessage tone="error">{errorText(state.fieldErrors.form)}</FormMessage> : null}
        {state.error && !state.fieldErrors ? <FormMessage tone="error">{errorText(state.error)}</FormMessage> : null}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="secondary" disabled={pending} aria-describedby={statusId} className="disabled:opacity-60">
          {t("saveEdit")}
        </Button>
        <Button variant="secondary" onClick={onDone}>
          {t("cancel")}
        </Button>
      </div>
    </form>
  );
}

/**
 * Edit and remove of one saved row. Removing asks for a second tap inline, like the workout discard, and it is allowed outside any window
 * (owner decision 10). Editing opens the same number fields under the row, prefilled with the visible values only. The two words are text
 * links in royal: red is for a form validation, never for a target or a total.
 */
export function TargetRowActions({ id, rowLabel, dateLabel, editable, visible, initial }: Props) {
  const t = useTranslations("Nutrition");
  const [mode, setMode] = useState<"view" | "edit" | "remove">("view");

  if (mode === "edit") return <EditRow id={id} visible={visible} initial={initial} onDone={() => setMode("view")} />;
  if (mode === "remove") {
    return (
      <form action={deleteTargetAction} role="group" aria-label={t("removeQuestion")} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="targetId" value={id} />
        <span className="text-base text-ink">{t("removeQuestion")}</span>
        <Button type="submit" variant="secondary">
          {t("removeYes")}
        </Button>
        <Button variant="secondary" onClick={() => setMode("view")} autoFocus>
          {t("cancel")}
        </Button>
      </form>
    );
  }
  return (
    <div className="flex items-center gap-4">
      {editable ? (
        <button type="button" onClick={() => setMode("edit")} aria-label={t("aria.editRow", { row: rowLabel, date: dateLabel })} className={`${summaryLinkClass} min-w-11 justify-center`}>
          {t("edit")}
        </button>
      ) : null}
      <button type="button" onClick={() => setMode("remove")} aria-label={t("aria.removeRow", { row: rowLabel, date: dateLabel })} className={`${summaryLinkClass} min-w-11 justify-center`}>
        {t("remove")}
      </button>
    </div>
  );
}
