import { Button } from "@/components/ui/button";
import { summaryTextButtonClass } from "@/components/ui/text-link";

// The outlined look of the secondary button, for a trigger that sits in a row of its own
const buttonTriggerClass =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border-2 border-royal px-6 text-center font-semibold text-royal hover:bg-royal hover:text-surface list-none [&::-webkit-details-marker]:hidden";

/**
 * Asks before a row of performed data is removed, with the same pattern as the discard of a workout: a native `details`, so
 * it works without client JavaScript. The summary is the trigger and, once open, the Cancel (it closes the details). The only
 * form is the Yes, so the first tap posts nothing. The texts come from the page, in the language of the person.
 * `fields` are the hidden inputs the action reads. `triggerLabel` is the visible word and `triggerName` the full name for a
 * screen reader, which starts with the visible word.
 */
export function ConfirmRemove({
  action,
  fields,
  triggerLabel,
  triggerName,
  question,
  confirmLabel,
  cancelLabel,
  look,
}: {
  action: (formData: FormData) => void | Promise<void>;
  fields: Record<string, string>;
  triggerLabel: string;
  triggerName: string;
  question: string;
  confirmLabel: string;
  cancelLabel: string;
  look: "text" | "button";
}) {
  return (
    <details className="group flex flex-col items-end gap-2">
      <summary className={look === "text" ? summaryTextButtonClass : buttonTriggerClass}>
        <span className="group-open:hidden">
          <span aria-hidden="true">{triggerLabel}</span>
          <span className="sr-only">{triggerName}</span>
        </span>
        <span className="hidden group-open:inline">{cancelLabel}</span>
      </summary>
      <div className="flex flex-col items-end gap-3">
        <p className="max-w-prose text-base text-ink">{question}</p>
        <form action={action}>
          {Object.entries(fields).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <Button type="submit" variant="danger">
            {confirmLabel}
          </Button>
        </form>
      </div>
    </details>
  );
}
