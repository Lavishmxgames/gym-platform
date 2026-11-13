import { useId, type ReactNode } from "react";
import { FormMessage, helpClass, labelClass } from "./field";
import { StatusIcon } from "./status-chip";

export type ScaleOption = {
  /** The value that is sent. An empty string is the explicit "no answer" option */
  value: string;
  /** What the person reads. For a scale with words it is the number and the word */
  label: ReactNode;
};

type Props = {
  /** The name of the radio group: the field name that the action reads */
  name: string;
  /** Id of the fieldset. A unique one is made when it is left out. The help id is `${id}-help` unless `helpId` is given, the error id `${id}-error` */
  id?: string;
  /** The question, already translated. It is the legend of the group */
  legend: ReactNode;
  help?: ReactNode;
  helpId?: string;
  error?: ReactNode;
  /** The explicit option for "no answer" (or "none"), already translated. It sends an empty value, as the select did */
  emptyLabel: string;
  options: ScaleOption[];
  /** The saved value, or null for none. Without one the empty option is the checked one */
  defaultValue: number | null;
  /** Something to tell about the chosen value, such as a notice. It sits under the chips in a live region that is always in the page, so a change is announced */
  status?: ReactNode;
  /** Called with the value after a change. It is for the one place that reads the answers while the person types */
  onSelect?: (value: string) => void;
  className?: string;
};

// A 44 px target at least (min-h-11 min-w-11), 16 px text. The real radio covers the whole chip, so a tap anywhere selects, and the
// native keyboard behaviour stays: Tab enters the group once, the arrow keys move and select, and without JavaScript it is still a form
// field. The state is told by a thicker royal border, a tint fill, bold text and a check mark, never by colour alone. Royal on tint 8.38
// to 1, navy on tint is in the contrast table, gray border on surface 8.15 to 1. The focus ring is drawn on the chip because the radio
// itself is transparent
const chip =
  "group relative inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-[14px] border-2 border-gray bg-surface px-4 text-base text-ink " +
  "has-checked:border-royal has-checked:bg-tint has-checked:font-semibold has-checked:text-navy has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus";

/**
 * A scale as a group of radio buttons: a fieldset with a legend, one labelled radio for each value and an explicit option for no
 * answer, which is the one checked when nothing was saved. The legend is the question, the help and the error are linked with
 * `aria-describedby`. The values are the same as the select it replaces, so the form data and the server validation do not change.
 */
export function ScaleField({ name, id, legend, help, helpId, error, emptyLabel, options, defaultValue, onSelect, status, className = "" }: Props) {
  const generated = useId();
  const fieldId = id ?? generated;
  const hasHelp = help !== undefined && help !== null && help !== false;
  const hasError = error !== undefined && error !== null && error !== false;
  const helpElementId = helpId ?? `${fieldId}-help`;
  const errorId = `${fieldId}-error`;
  const described = [hasHelp ? helpElementId : undefined, hasError ? errorId : undefined].filter(Boolean).join(" ");
  const checked = defaultValue === null ? "" : String(defaultValue);
  const all: ScaleOption[] = [{ value: "", label: emptyLabel }, ...options];
  return (
    // The fieldset takes the focus by script after a failed save (tabIndex -1), and a screen reader then reads the legend
    <fieldset id={fieldId} tabIndex={-1} aria-describedby={described || undefined} className={`flex min-w-0 flex-col gap-2 outline-offset-2 ${className}`}>
      <legend className={`${labelClass} mb-2 p-0`}>{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {all.map((option) => {
          const optionId = `${fieldId}-${option.value === "" ? "none" : option.value}`;
          return (
            <label key={option.value} htmlFor={optionId} className={chip}>
              <input
                id={optionId}
                type="radio"
                autoComplete="off"
                name={name}
                value={option.value}
                defaultChecked={option.value === checked}
                onChange={onSelect ? () => onSelect(option.value) : undefined}
                className="absolute inset-0 m-0 size-full min-h-11 min-w-11 cursor-pointer appearance-none text-base opacity-0"
              />
              <span>{option.label}</span>
              <StatusIcon state="done" size={12} className="absolute right-1 top-1 hidden group-has-checked:block" />
            </label>
          );
        })}
      </div>
      {status !== undefined ? <div role="status">{status}</div> : null}
      {hasHelp ? (
        <p id={helpElementId} className={helpClass}>
          {help}
        </p>
      ) : null}
      {hasError ? (
        <FormMessage tone="error" id={errorId}>
          {error}
        </FormMessage>
      ) : null}
    </fieldset>
  );
}
