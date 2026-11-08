"use client";

import { convertTypedWeight, formatWeight, type WeightUnit } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, inputClass, selectClass } from "@/components/ui/field";

type Props = {
  value: string;
  onValueChange: (value: string) => void;
  unit: WeightUnit;
  onUnitChange: (unit: WeightUnit) => void;
  /** Id of the status region of the form, so the field points at it. */
  describedBy: string;
  invalid: boolean;
  /** The number can be limited, for the estimator and the max form it is 2000 */
  max?: number;
  /** Text of the label of the number. The default is the total weight on a bar, which is wrong for a body weight */
  label?: string;
};

type Note = { kind: "converted"; text: string } | { kind: "failed" } | null;

/**
 * A weight and its unit. Changing the unit does NOT change the number, the person decides: when the unit differs
 * from the one the number was typed in, a button offers to convert it (rounded to the plates of the new unit) and the
 * result is announced. If the person ignores it, the typed number stays as it is and is saved in the unit shown.
 * The fields are named weightValue and weightUnit, the actions read them.
 */
export function WeightField({ value, onValueChange, unit, onUnitChange, describedBy, invalid, max = 2000, label }: Props) {
  const t = useTranslations("Maxes");
  const log = useTranslations("Log");
  const noteId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  // The unit in which the number in the field was typed or last converted
  const [typedUnit, setTypedUnit] = useState<WeightUnit>(unit);
  const [note, setNote] = useState<Note>(null);

  const number = Number(value);
  const hasNumber = value.trim() !== "" && Number.isFinite(number);
  const pending = typedUnit !== unit && hasNumber;

  function convert() {
    const converted = convertTypedWeight(number, typedUnit, unit);
    if (converted === null) {
      setNote({ kind: "failed" });
      return;
    }
    onValueChange(String(converted));
    setTypedUnit(unit);
    setNote({ kind: "converted", text: t("converted", { weight: formatWeight(converted, unit) }) });
    // The button disappears, so focus goes to the number that just changed
    inputRef.current?.focus();
  }

  return (
    <div className="flex flex-col gap-2">
      {/* The number takes the room, the unit is a short select. Both stay on one row at any width and the labels wrap instead of being cut */}
      <div className="grid grid-cols-[minmax(0,1fr)_7rem] items-end gap-3">
        <Field label={label ?? log("weight")} describedBy={`${describedBy} ${noteId}`}>
          {(control) => (
            <input
              {...control}
              ref={inputRef}
              name="weightValue"
              autoComplete="off"
              aria-invalid={invalid ? true : undefined}
              type="number"
              inputMode="decimal"
              min={0}
              max={max}
              step="any"
              required
              value={value}
              onChange={(event) => {
                // What is typed now is in the unit that is selected
                setTypedUnit(unit);
                setNote(null);
                onValueChange(event.target.value);
              }}
              className={inputClass}
            />
          )}
        </Field>
        <Field label={log("unit")}>
          {(control) => (
            <select
              {...control}
              name="weightUnit"
              value={unit}
              onChange={(event) => {
                setNote(null);
                onUnitChange(event.target.value as WeightUnit);
              }}
              className={selectClass}
            >
              <option value="kg">kg</option>
              <option value="lb">lb</option>
            </select>
          )}
        </Field>
      </div>
      {pending ? (
        <Button variant="secondary" onClick={convert} className="self-start">
          {t("convert", { value: formatWeight(number, typedUnit), unit })}
        </Button>
      ) : null}
      <p id={noteId} aria-live="polite" className="min-h-5 text-sm text-gray">
        {pending ? t("convertHint") : null}
        {!pending && note?.kind === "converted" ? note.text : null}
        {note?.kind === "failed" ? t("convertFailed") : null}
      </p>
    </div>
  );
}
