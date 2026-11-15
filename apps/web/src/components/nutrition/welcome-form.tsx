"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { activateNutritionAction, type NutritionState } from "@/app/actions/nutrition";
import { Button } from "@/components/ui/button";
import { FormMessage, helpClass, labelClass } from "@/components/ui/field";
import { CheckIcon } from "@/components/ui/icons";

// The pills of the profile form: a real radio hidden from sight inside a label of 44 px, filled navy with a check when chosen
const pillClass = "relative flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-full px-5 text-base font-semibold text-navy has-checked:bg-navy has-checked:text-surface has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-royal";

/**
 * The one decision of the welcome screen (owner decision 2): "Do you want to see calories?". No is chosen before the person touches anything, so
 * calories start hidden unless the person picks yes. The button is the one filled button of the screen. Real radio buttons, they work without script.
 */
export function WelcomeForm() {
  const t = useTranslations("Nutrition");
  const [state, formAction, pending] = useActionState<NutritionState, FormData>(activateNutritionAction, {});
  const helpId = useId();
  const statusId = useId();
  return (
    <form action={formAction} className="flex flex-col gap-5">
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className={`${labelClass} mb-2`}>{t("caloriesQuestion")}</legend>
        <div className="inline-flex max-w-full flex-wrap gap-1 self-start rounded-3xl border border-gray/25 bg-surface p-1">
          <label className={pillClass}>
            <input type="radio" name="showCalories" value="no" defaultChecked autoComplete="off" aria-describedby={helpId} className="peer sr-only min-h-11 text-base" />
            <CheckIcon className="hidden size-4 peer-checked:block" />
            {t("caloriesNo")}
          </label>
          <label className={pillClass}>
            <input type="radio" name="showCalories" value="yes" autoComplete="off" aria-describedby={helpId} className="peer sr-only min-h-11 text-base" />
            <CheckIcon className="hidden size-4 peer-checked:block" />
            {t("caloriesYes")}
          </label>
        </div>
      </fieldset>
      <p id={helpId} className={helpClass}>
        {t("caloriesQuestionHelp")}
      </p>
      <div id={statusId} aria-live="polite" className="empty:hidden">
        {state.error ? <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage> : null}
      </div>
      <Button type="submit" disabled={pending} aria-describedby={statusId} className="disabled:opacity-60 max-sm:w-full">
        {t("turnOn")}
      </Button>
    </form>
  );
}
