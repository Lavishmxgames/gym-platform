import type { EntryUnit, MenuItemRead, TargetVisibility } from "@gym/shared";
import { useEntryText } from "./entry-text";

/**
 * A line of a menu as the screens draw it. It is built on the server from the columns the person may see, so a hidden calorie or macro is not a key of
 * it (it was never selected). The amount is the one that was WRITTEN in the menu, as typed. Prescribed data: nothing here came from the log
 */
export type MenuLineView = {
  id: string;
  name: string;
  enteredValue: number | null;
  enteredUnit: EntryUnit | null;
  portionLabel: string | null;
  grams: number | null;
  ml: number | null;
  notes: string | null;
  kcal?: number | null | undefined;
  protein_g?: number | null | undefined;
  carbs_g?: number | null | undefined;
  fat_g?: number | null | undefined;
};

export function toMenuLineView(item: MenuItemRead, visible: Pick<TargetVisibility, "kcal" | "macros">): MenuLineView {
  return {
    id: item.id,
    name: item.name,
    enteredValue: item.entered_value ?? null,
    enteredUnit: item.entered_unit ?? null,
    portionLabel: item.portion_label ?? null,
    grams: item.grams ?? null,
    ml: item.ml ?? null,
    notes: item.notes ?? null,
    // Only what the query asked for is here: a hidden column is absent
    ...(visible.kcal ? { kcal: item.kcal ?? null } : {}),
    ...(visible.macros ? { protein_g: item.protein_g ?? null, carbs_g: item.carbs_g ?? null, fat_g: item.fat_g ?? null } : {}),
  };
}

/** The name first, the amount as written under it, and the numbers in the same small gray text. Same rhythm as a line of the log */
export function MenuLineText({ line }: { line: MenuLineView }) {
  const { typedAmount, facts } = useEntryText();
  const typedText = typedAmount(line.enteredValue, line.enteredUnit, line.portionLabel);
  const factsText = facts(line);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="text-base font-semibold break-words text-ink">{line.name}</p>
      {typedText ? <p className="text-base text-ink">{typedText}</p> : null}
      {factsText ? <p className="text-sm text-gray">{factsText}</p> : null}
      {line.notes ? <p className="text-sm break-words text-gray">{line.notes}</p> : null}
    </div>
  );
}
