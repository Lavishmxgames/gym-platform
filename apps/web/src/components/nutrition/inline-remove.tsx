"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { summaryLinkClass } from "@/components/ui/text-link";

type Props = {
  /** A server action that removes by the hidden fields and redirects. Void, POST only */
  action: (formData: FormData) => void | Promise<void>;
  /** The hidden fields of the form: the id and the day. The owner is never one of them, it comes from the session */
  fields: Record<string, string>;
  /** The question of the second step, already translated */
  question: string;
  /** The name of the first step for a screen reader, for example "Remove Rolled oats" */
  label: string;
};

/**
 * Removing asks for a second tap in the same line, like the workout discard and the targets (owner decision 10): the first step is a text link,
 * the second is a short question with two outlined buttons. Red is for form validation only, so a quantity is never drawn in red (ADR 0029).
 * The focus goes to the safe answer, No.
 */
export function InlineRemove({ action, fields, question, label }: Props) {
  const t = useTranslations("Nutrition");
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} aria-label={label} className={`${summaryLinkClass} min-w-11 justify-center`}>
        {t("remove")}
      </button>
    );
  }
  return (
    <form action={action} role="group" aria-label={question} className="flex flex-wrap items-center gap-3">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <span className="text-base text-ink">{question}</span>
      <Button type="submit" variant="secondary">
        {t("removeYes")}
      </Button>
      <Button variant="secondary" onClick={() => setAsking(false)} autoFocus>
        {t("cancel")}
      </Button>
    </form>
  );
}
