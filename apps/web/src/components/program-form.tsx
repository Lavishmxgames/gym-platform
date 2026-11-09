"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { createProgramAction, type ProgramState } from "@/app/actions/programs";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, inputClass, selectClass } from "@/components/ui/field";

/** The form that creates a program from a template or empty. Its button is the one filled button of its page */
export function ProgramForm() {
  const t = useTranslations("Programs");
  const [state, formAction, pending] = useActionState<ProgramState, FormData>(createProgramAction, {});
  const statusId = useId();

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      <Field label={t("name")} describedBy={statusId} error={state.error === "invalid_input" ? t("errors.invalid_input") : undefined}>
        {(control) => <input {...control} name="name" autoComplete="off" type="text" required maxLength={120} className={inputClass} />}
      </Field>
      <Field label={t("goal")}>{(control) => <input {...control} name="goal" autoComplete="off" type="text" maxLength={500} className={inputClass} />}</Field>
      <Field label={t("template")} help={t("templateHelp")}>
        {(control) => (
          <select {...control} name="template" defaultValue="full_body_3" className={selectClass}>
            <option value="full_body_3">{t("templates.full_body_3")}</option>
            <option value="conditioning_2">{t("templates.conditioning_2")}</option>
            <option value="blank">{t("templates.blank")}</option>
          </select>
        )}
      </Field>
      <div id={statusId} aria-live="polite" className="min-h-6">
        {state.error && state.error !== "invalid_input" ? (
          <FormMessage tone="error" size="base">
            {t(`errors.${state.error}`)}
          </FormMessage>
        ) : null}
      </div>
      <Button type="submit" disabled={pending} className="self-start disabled:opacity-60">
        {t("create")}
      </Button>
    </form>
  );
}
