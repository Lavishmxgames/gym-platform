"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { saveNutritionPreferencesAction, type NutritionState } from "@/app/actions/nutrition";
import { Button } from "@/components/ui/button";
import { FormMessage, helpClass } from "@/components/ui/field";
import { ToggleField } from "./toggle-field";

/**
 * The nutrition preferences in My account: use nutrition, do not show calories, do not show macros, do not show water. It is its own form with its own save, so
 * it never touches the profile and never reloads the page, so unsaved edits of the profile stay, and its result shows as a plain line here. The
 * button is an outline one because the page already has its one filled button, the save of the profile.
 * The values come from the row that the page read, which says `on` here, so the form is drawn only when nutrition is on.
 */
export function NutritionPreferencesForm({ hideCalories, hideMacros, hideWater }: { hideCalories: boolean; hideMacros: boolean; hideWater: boolean }) {
  const t = useTranslations("Nutrition.account");
  const errors = useTranslations("Nutrition.errors");
  const [state, formAction, pending] = useActionState<NutritionState, FormData>(saveNutritionPreferencesAction, {});
  const statusId = useId();
  return (
    <form action={formAction} className="flex flex-col gap-5">
      <ToggleField name="nutritionEnabled" label={t("turnOn")} help={t("turnOnHelp")} defaultChecked />
      <div className="border-t border-gray/25 pt-5">
        <ToggleField name="hideCalories" label={t("hideCalories")} help={t("hideCaloriesHelp")} defaultChecked={hideCalories} />
      </div>
      <div className="border-t border-gray/25 pt-5">
        <ToggleField name="hideMacros" label={t("hideMacros")} help={t("hideMacrosHelp")} defaultChecked={hideMacros} />
      </div>
      <div className="border-t border-gray/25 pt-5">
        <ToggleField name="hideWater" label={t("hideWater")} help={t("hideWaterHelp")} defaultChecked={hideWater} />
      </div>
      <p className={`${helpClass} border-t border-gray/25 pt-5`}>{t("dataHelp")}</p>
      <p className={helpClass}>{t("saveHelp")}</p>
      <div id={statusId} aria-live="polite" className="empty:hidden">
        {state.error ? <FormMessage tone="error">{errors(state.error)}</FormMessage> : null}
        {state.saved ? <FormMessage tone="neutral">{t("savedStatus")}</FormMessage> : null}
      </div>
      <Button type="submit" variant="secondary" disabled={pending} aria-describedby={statusId} className="disabled:opacity-60 sm:self-start max-sm:w-full">
        {t("save")}
      </Button>
    </form>
  );
}
