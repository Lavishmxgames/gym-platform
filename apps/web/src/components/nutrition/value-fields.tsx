"use client";

import { TARGET_MAX, visibleValueKeys, type TargetVisibility } from "@gym/shared";
import { useTranslations } from "next-intl";
import type { TargetFieldError } from "@/app/actions/nutrition-targets";
import { Field, inputClass } from "@/components/ui/field";

type Props = {
  /** The prefix of the field names: `all_`, `day_0_`, or empty for one saved row */
  prefix: string;
  visible: TargetVisibility;
  values: Record<string, string>;
  onChange: (name: string, value: string) => void;
  errors: Record<string, TargetFieldError> | undefined;
};

/**
 * The number fields of one row of targets: kcal, protein, carbohydrate, fat and water, each optional, only the ones that are visible. Text
 * inputs with a decimal keypad, so a comma works, and the server reads them with the same parser as the tests. 16 px text, 52 px tall.
 * Each field has its own label, and its error sits under it with an icon, linked with aria-describedby.
 */
export function ValueFields({ prefix, visible, values, onChange, errors }: Props) {
  const t = useTranslations("Nutrition");
  const errorText = useTranslations("Nutrition.errors");
  return (
    <div className="grid grid-cols-1 items-start gap-4 min-[480px]:grid-cols-2 sm:grid-cols-3">
      {visibleValueKeys(visible).map((key) => {
        const name = `${prefix}${key}`;
        const error = errors?.[name];
        return (
          <Field key={key} label={t(`fields.${key}`)} error={error ? errorText(error, { max: TARGET_MAX[key] }) : undefined}>
            {(control) => (
              <input
                {...control}
                name={name}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={values[name] ?? ""}
                onChange={(event) => onChange(name, event.target.value)}
                className={inputClass}
              />
            )}
          </Field>
        );
      })}
    </div>
  );
}
