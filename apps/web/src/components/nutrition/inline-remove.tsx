import { useTranslations } from "next-intl";
import { ConfirmAction } from "@/components/confirm-action";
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
 * Removing asks for a second tap with `ConfirmAction` (owner decision 10): the first step is a text link, the second is a short question with
 * an outlined Yes, and the link becomes Cancel. Red is for form validation only, so a quantity is never drawn in red (ADR 0029).
 */
export function InlineRemove({ action, fields, question, label }: Props) {
  const t = useTranslations("Nutrition");
  return (
    <ConfirmAction
      action={action}
      fields={fields}
      cancelLabel={t("cancel")}
      summaryClass={`${summaryLinkClass} min-w-11 list-none justify-center [&::-webkit-details-marker]:hidden`}
      groupLabel={question}
      formClass="flex flex-wrap items-center gap-3"
      trigger={
        <span className="group-open:hidden">
          <span aria-hidden="true">{t("remove")}</span>
          <span className="sr-only">{label}</span>
        </span>
      }>
      <span className="text-base text-ink">{question}</span>
      <Button type="submit" variant="secondary">
        {t("removeYes")}
      </Button>
    </ConfirmAction>
  );
}
