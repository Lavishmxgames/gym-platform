import { useId, type ReactNode } from "react";
import { AlertIcon, CheckIcon } from "./icons";

// The form pieces of the private app, with the look approved on the access screens (ADR 0014): 52 px tall, a 1.5 px gray border
// (gray on stone 6.97 to 1, gray on surface 8.15 to 1, both above the 3 to 1 of non text contrast), surface background and 16 px text.
// The royal focus ring comes from globals.css. Each class is one whole literal so the scan tests can read it.
// An invalid control also changes its border to the danger colour, but the error text with its icon is what tells the person.
export const inputClass = "min-h-13 w-full min-w-0 rounded-[14px] border-[1.5px] border-gray bg-surface px-4 text-base text-ink aria-[invalid=true]:border-danger";
export const selectClass = "min-h-13 w-full min-w-0 rounded-[14px] border-[1.5px] border-gray bg-surface px-4 text-base text-ink aria-[invalid=true]:border-danger";
export const textareaClass = "min-h-13 w-full min-w-0 rounded-[14px] border-[1.5px] border-gray bg-surface px-4 py-3 text-base text-ink aria-[invalid=true]:border-danger";
/** The label above a control. It wraps, it never truncates */
export const labelClass = "text-[15px] font-semibold leading-snug text-ink";
/** Help under a control: 14 px, gray on surface 8.15 to 1 */
export const helpClass = "text-sm text-gray";

/**
 * A problem or a result, written in words with an icon so colour is never the only sign (WCAG 1.4.1).
 * Danger on surface and on stone, success on surface and on stone, all above 4.5 to 1 in the contrast test.
 * `neutral` is a plain line of ink with no icon and no colour, for a confirmation that sits next to a number (nutrition, ADR 0029): a check or
 * a green line there would read as a verdict on the number.
 */
export function FormMessage({
  tone,
  id,
  role,
  size = "sm",
  children,
}: {
  tone: "error" | "success" | "neutral";
  id?: string;
  role?: "alert" | "status";
  size?: "sm" | "base";
  children: ReactNode;
}) {
  const color = tone === "error" ? "text-danger" : tone === "success" ? "text-success" : "text-ink";
  return (
    <p id={id} role={role} className={`flex items-start gap-2 font-medium ${size === "base" ? "text-base" : "text-sm"} ${color}`}>
      {tone === "error" ? <AlertIcon className="mt-0.5" /> : tone === "success" ? <CheckIcon className="mt-0.5" /> : null}
      <span>{children}</span>
    </p>
  );
}

/** What a control needs to be wired to its label, its help and its error */
export type Control = { id: string; "aria-describedby"?: string; "aria-invalid"?: true };

type FieldProps = {
  label: ReactNode;
  /** Id of the control. A unique one is made when it is left out. The error id is `${id}-error` and the help id `${id}-help` */
  id?: string;
  /** Text under the control. It is linked with aria-describedby */
  help?: ReactNode;
  /** Id of the help when something else already points at it */
  helpId?: string;
  /** The problem with this field, already translated. It is linked with aria-describedby and sets aria-invalid */
  error?: ReactNode;
  /** Other ids the control is described by, for example a status region */
  describedBy?: string;
  className?: string;
  /** Receives the props the control needs: spread them on the input, select or textarea */
  children: (control: Control) => ReactNode;
};

/**
 * A label, one control, help under it and an error. The label is tied to the control with `htmlFor`, and the help, the
 * error and any extra id are listed in `aria-describedby` in that order. Use the classes `inputClass`, `selectClass` and
 * `textareaClass` on the control.
 */
export function Field({ label, id, help, helpId, error, describedBy, className = "", children }: FieldProps) {
  const generated = useId();
  const controlId = id ?? generated;
  const helpElementId = helpId ?? `${controlId}-help`;
  const errorId = `${controlId}-error`;
  const hasError = error !== undefined && error !== null && error !== false;
  const hasHelp = help !== undefined && help !== null && help !== false;
  const described = [hasHelp ? helpElementId : undefined, hasError ? errorId : undefined, describedBy].filter(Boolean).join(" ");
  const control: Control = { id: controlId, ...(described ? { "aria-describedby": described } : {}), ...(hasError ? { "aria-invalid": true as const } : {}) };
  return (
    <div className={`flex min-w-0 flex-col gap-2 ${className}`}>
      <label htmlFor={controlId} className={labelClass}>
        {label}
      </label>
      {children(control)}
      {hasHelp ? (
        <p id={helpElementId} className={helpClass}>
          {help}
        </p>
      ) : null}
      {hasError ? <FormMessage tone="error" id={errorId}>{error}</FormMessage> : null}
    </div>
  );
}
