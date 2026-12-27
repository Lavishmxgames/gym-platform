import type { ReactNode } from "react";

/**
 * The one confirmation before a destructive action (issue 149): a native `details`, so it works without client JavaScript. The summary is
 * the trigger and, once open, the Cancel (it closes the details, and the focus stays on it, the safe answer). The only form is the Yes, so
 * the first tap posts nothing. The form always carries `confirm=yes`, which a server action can require with `isConfirmed`.
 * `trigger` is the closed content of the summary, hidden with `group-open:hidden`. `intro` sits above the form and `children` inside it,
 * with the submit button.
 */
export function ConfirmAction({
  action,
  fields,
  trigger,
  cancelLabel,
  summaryClass,
  className = "group",
  bodyClass,
  formClass,
  intro,
  groupLabel,
  children,
}: {
  action: (formData: FormData) => void | Promise<void>;
  /** The hidden inputs the action reads. The owner is never one of them, it comes from the session */
  fields: Record<string, string>;
  trigger: ReactNode;
  cancelLabel: string;
  summaryClass: string;
  className?: string;
  bodyClass?: string;
  formClass?: string;
  intro?: ReactNode;
  /** The question, read by a screen reader when the focus reaches the Yes */
  groupLabel?: string;
  children: ReactNode;
}) {
  return (
    <details className={className}>
      <summary className={`min-h-11 ${summaryClass}`}>
        {trigger}
        <span className="hidden group-open:inline">{cancelLabel}</span>
      </summary>
      <div className={bodyClass}>
        {intro}
        <form action={action} role={groupLabel ? "group" : undefined} aria-label={groupLabel} className={formClass}>
          {Object.entries(fields).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <input type="hidden" name="confirm" value="yes" />
          {children}
        </form>
      </div>
    </details>
  );
}
