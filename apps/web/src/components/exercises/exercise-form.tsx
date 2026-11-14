"use client";

import { exerciseCategories, exerciseEquipmentIds, loadRules, prescriptionMeasures } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { createExerciseAction, updateExerciseAction, type ExerciseFormState } from "@/app/actions/exercises";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, inputClass, selectClass, textareaClass } from "@/components/ui/field";
import { Link } from "@/i18n/navigation";
import { equipmentText } from "./labels";

export type ExerciseFormValues = {
  id: string;
  nameEs: string;
  nameEn: string;
  descriptionEs: string;
  descriptionEn: string;
  category: string;
  equipment: string;
  /** Empty means no default */
  defaultMeasure: string;
  defaultLoadRule: string;
};

/**
 * The form of an own exercise, to create or to edit. The names and descriptions go in two groups, Spanish and English. The owner,
 * the slug and the origin are not fields: the action sets them. Its button is the one filled button of its page. Equipment is one
 * of the known identifiers or none, so it can be translated and filtered.
 */
export function ExerciseForm({ mode, values, cancelHref }: { mode: "create" | "edit"; values?: ExerciseFormValues; cancelHref: string }) {
  const t = useTranslations("Exercises.form");
  const te = useTranslations("Exercises");
  const tc = useTranslations("Exercises.category");
  const [state, formAction, pending] = useActionState<ExerciseFormState, FormData>(mode === "create" ? createExerciseAction : updateExerciseAction, {});
  const statusId = useId();

  return (
    <form action={formAction} className="flex flex-col gap-6" noValidate>
      {mode === "edit" && values ? <input type="hidden" name="exerciseId" value={values.id} /> : null}
      <p className="text-sm text-gray">{t("nameHelp")}</p>
      {(
        [
          ["Es", t("spanish"), values?.nameEs, values?.descriptionEs],
          ["En", t("english"), values?.nameEn, values?.descriptionEn],
        ] as const
      ).map(([suffix, legend, name, description]) => (
        <fieldset key={suffix} className="flex min-w-0 flex-col gap-4 rounded-3xl border border-gray/25 p-4 sm:p-5">
          <legend className="px-2 text-base font-semibold text-ink">{legend}</legend>
          <Field label={t("name")} describedBy={statusId}>
            {(control) => <input {...control} name={`name${suffix}`} defaultValue={name ?? ""} autoComplete="off" type="text" maxLength={120} className={inputClass} />}
          </Field>
          <Field label={t("description")}>{(control) => <textarea {...control} name={`description${suffix}`} autoComplete="off" defaultValue={description ?? ""} maxLength={2000} rows={3} className={textareaClass} />}</Field>
        </fieldset>
      ))}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("category")}>
          {(control) => (
            <select {...control} name="category" defaultValue={values?.category ?? "strength"} className={selectClass}>
              {exerciseCategories.map((category) => (
                <option key={category} value={category}>
                  {tc(category)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t("equipment")}>
          {(control) => (
            <select {...control} name="equipment" defaultValue={values?.equipment ?? ""} className={selectClass}>
              <option value="">{t("noEquipment")}</option>
              {exerciseEquipmentIds.map((id) => (
                <option key={id} value={id}>
                  {equipmentText(te, id)}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <fieldset className="flex min-w-0 flex-col gap-4 rounded-3xl border border-gray/25 p-4 sm:p-5">
        <legend className="px-2 text-base font-semibold text-ink">{t("defaultsTitle")}</legend>
        <p className="text-sm text-gray">{t("defaultsHelp")}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("defaultMeasure")}>
            {(control) => (
              <select {...control} name="defaultMeasure" defaultValue={values?.defaultMeasure ?? ""} className={selectClass}>
                <option value="">{t("noDefault")}</option>
                {prescriptionMeasures.map((measure) => (
                  <option key={measure} value={measure}>
                    {t(`measure.${measure}`)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={t("defaultLoadRule")}>
            {(control) => (
              <select {...control} name="defaultLoadRule" defaultValue={values?.defaultLoadRule ?? ""} className={selectClass}>
                <option value="">{t("noDefault")}</option>
                {loadRules.map((rule) => (
                  <option key={rule} value={rule}>
                    {t(`loadRule.${rule}`)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
      </fieldset>
      <div id={statusId} aria-live="polite" className="min-h-6">
        {state.error ? (
          <FormMessage tone="error" size="base">
            {t(`errors.${state.error}`)}
          </FormMessage>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <Button type="submit" disabled={pending} className="disabled:opacity-60">
          {mode === "create" ? t("create") : t("save")}
        </Button>
        <Link href={cancelHref} className="inline-flex min-h-11 items-center font-semibold text-royal">
          {t("cancel")}
        </Link>
      </div>
    </form>
  );
}
