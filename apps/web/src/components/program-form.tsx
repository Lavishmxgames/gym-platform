"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { createProgramAction, type ProgramState } from "@/app/actions/programs";

export function ProgramForm() {
  const t = useTranslations("Programs");
  const [state, formAction, pending] = useActionState<ProgramState, FormData>(createProgramAction, {});
  const field = "rounded border border-neutral-300 px-3 py-2";

  return (
    <form action={formAction} className="flex flex-col gap-3" noValidate>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("name")}</span>
        <input name="name" type="text" required maxLength={120} className={field} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("goal")}</span>
        <input name="goal" type="text" maxLength={500} className={field} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("template")}</span>
        <select name="template" defaultValue="full_body_3" className={field}>
          <option value="full_body_3">{t("templates.full_body_3")}</option>
          <option value="conditioning_2">{t("templates.conditioning_2")}</option>
          <option value="blank">{t("templates.blank")}</option>
        </select>
      </label>
      <p className="text-xs text-neutral-600">{t("templateHelp")}</p>
      <div aria-live="polite" className="min-h-5 text-sm">
        {state.error ? <p className="text-red-700">{t(`errors.${state.error}`)}</p> : null}
      </div>
      <button type="submit" disabled={pending} className="rounded bg-neutral-900 px-4 py-2 text-white disabled:opacity-60">
        {t("create")}
      </button>
    </form>
  );
}
