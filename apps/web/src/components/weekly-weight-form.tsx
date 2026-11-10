"use client";

import { type WeightUnit } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { saveWeeklyWeightAction, type WeightState } from "@/app/actions/check-in";
import { BlockError } from "@/components/ui/block-error";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormMessage, helpClass } from "@/components/ui/field";
import { InfoIcon } from "@/components/ui/icons";
import { Section } from "@/components/ui/section";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { WeightField } from "@/components/weight-field";

type Props = {
  /** The unit of the profile, the person can change it for one entry and it is always stored in kg */
  unit: WeightUnit;
  /** No weight in the last 7 days. A calm reminder is shown, never a warning and never when it is false */
  reminderDue: boolean;
  /** The last weight, already written in the unit of the profile, or null when there is none */
  lastWeight: { text: string; day: string } | null;
  /**
   * The person chose to hide their weight (profile setting, ADR 0017). The form is collapsed behind a line that says it is
   * optional, with no reminder and no last weight, so nothing on the screen asks for the number or shows it.
   */
  optional?: boolean;
  /** The last weight could not be read: a calm error with a link to load the page again. Then there is no reminder and no last weight, and the form still works */
  readFailed?: { href: string };
};

/**
 * The weekly weight, entered from the check-in screen and stored in body_metrics. It is its own small form so it can
 * be sent without a check-in. Like the other forms it is sent from a handler and stays disabled until React hydrates,
 * so a native submit can never be a GET with the weight in the address. Its button is an outline one: the filled button
 * of the screen is the one that saves the check-in.
 */
export function WeeklyWeightForm({ unit, reminderDue, lastWeight, optional = false, readFailed }: Props) {
  const t = useTranslations("CheckIn.weight");
  const tPage = useTranslations("CheckIn");
  const statusId = useId();
  const [value, setValue] = useState("");
  // The collapsed panel opens after a save or an error, so the status message is never hidden inside it
  const [open, setOpen] = useState(false);
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(unit);
  const [state, action, pending] = useActionState<WeightState, FormData>(async (previous, formData) => {
    const result = await saveWeeklyWeightAction(previous, formData);
    if (result.saved) setValue("");
    if (result.saved || result.error) setOpen(true);
    return result;
  }, {});
  const guard = useGuardedSubmit(action);

  const fields = (
    <>
      {reminderDue && !optional && !state.saved ? (
        <p role="note" className="flex items-start gap-3 rounded-2xl bg-tint px-4 py-3 text-base text-ink">
          <InfoIcon className="mt-0.5 text-royal" />
          <span>{t("reminder")}</span>
        </p>
      ) : null}
      {readFailed && !optional ? <BlockError message={tPage("weightError")} retry={tPage("retry")} href={readFailed.href} /> : null}
      {lastWeight && !optional ? <p className="text-base text-gray">{t("last", { weight: lastWeight.text, day: lastWeight.day })}</p> : null}
      <form method="post" onSubmit={guard.onSubmit} className="flex flex-col gap-4" noValidate>
        <WeightField value={value} onValueChange={setValue} unit={weightUnit} onUnitChange={setWeightUnit} describedBy={statusId} invalid={Boolean(state.error)} label={t("field")} max={weightUnit === "kg" ? 500 : 1102} />
        <p className={helpClass}>{optional ? t("optionalHelp") : t("help")}</p>
        <p className={helpClass}>{t("separate")}</p>
        <div id={statusId} role="status" className="min-h-6 text-base">
          {state.error ? (
            <FormMessage tone="error" size="base">
              {t(`errors.${state.error}`)}
            </FormMessage>
          ) : null}
          {state.saved && !state.error ? (
            <FormMessage tone="success" size="base">
              {t("saved")}
            </FormMessage>
          ) : null}
        </div>
        <Button type="submit" variant="secondary" size="lg" disabled={pending || !guard.ready} className="w-full disabled:opacity-60 sm:w-auto sm:self-start">
          {t("save")}
        </Button>
      </form>
    </>
  );

  if (optional) {
    return (
      <Card level="secondary">
        <details className="group" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary className="flex min-h-11 cursor-pointer items-center text-lg font-bold tracking-tight text-ink">{t("optionalSummary")}</summary>
          <div className="mt-4 flex flex-col gap-4">{fields}</div>
        </details>
      </Card>
    );
  }

  return (
    <Section id="weight" title={t("title")}>
      <Card level="secondary">{fields}</Card>
    </Section>
  );
}
