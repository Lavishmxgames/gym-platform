import { useId } from "react";
import { helpClass } from "@/components/ui/field";
import { CheckIcon } from "@/components/ui/icons";

/**
 * A switch for a preference: a real checkbox (it posts "on" or nothing and works without script) drawn as the switch of "do not show my weight"
 * in My account (ADR 0017). The knob carries a check when it is on, so colour is never the only sign. 44 px target, the help is linked to the control.
 */
export function ToggleField({ name, label, help, defaultChecked }: { name: string; label: string; help: string; defaultChecked: boolean }) {
  const helpId = useId();
  return (
    <div className="flex flex-col gap-2">
      <label className="group flex min-h-11 items-center gap-3 text-base font-semibold text-ink">
        <input type="checkbox" name={name} defaultChecked={defaultChecked} autoComplete="off" aria-describedby={helpId} className="peer sr-only min-h-11 text-base" />
        <span
          aria-hidden="true"
          className="relative h-8 w-14 shrink-0 rounded-full border-2 border-gray bg-surface group-has-checked:border-royal group-has-checked:bg-royal group-has-focus-visible:outline-2 group-has-focus-visible:outline-offset-2 group-has-focus-visible:outline-royal">
          <span className="absolute top-0.5 left-0.5 flex size-6 items-center justify-center rounded-full bg-gray text-surface group-has-checked:translate-x-6 group-has-checked:bg-surface group-has-checked:text-royal">
            <CheckIcon className="hidden size-4 group-has-checked:block" />
          </span>
        </span>
        <span>{label}</span>
      </label>
      <p id={helpId} className={helpClass}>
        {help}
      </p>
    </div>
  );
}
