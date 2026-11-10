type Translator = { (key: string): string; has: (key: string) => boolean };

/**
 * The words for an identifier of the library (`trap_bar`, `lower_back`). An own exercise can hold free text in `equipment`
 * (the column is text up to 80 characters), so a value that is not a known identifier is shown as it is written.
 * `t` is the translator of the namespace `Exercises`.
 */
export function equipmentText(t: Translator, value: string): string {
  return t.has(`equipment.${value}`) ? t(`equipment.${value}`) : value;
}

export function muscleText(t: Translator, value: string): string {
  return t.has(`muscle.${value}`) ? t(`muscle.${value}`) : value;
}
