import type { EntryUnit, Meal } from "@gym/shared";

// What the log screens hold on the client. They are built on the server from the columns that the person may see, so a hidden value is not a key of
// any of these (it was never selected), and nothing here carries the owner or a column that the screen does not draw.

export type FoodOption = {
  id: string;
  name: string;
  /** Per 100 g. Present only when the person sees calories (or macros): a hidden value was never read */
  kcal_per_100g?: number | null | undefined;
  protein_g?: number | null | undefined;
  carbs_g?: number | null | undefined;
  fat_g?: number | null | undefined;
  portions: { id: string; label: string; grams: number }[];
};

export type EntryItem = {
  id: string;
  meal: Meal;
  name: string;
  enteredValue: number | null;
  enteredUnit: EntryUnit | null;
  portionLabel: string | null;
  grams: number | null;
  ml: number | null;
  /** The entry still has its link to an own food. A deleted food leaves false, and the copied values stay */
  hasFood: boolean;
  kcal?: number | null | undefined;
  protein_g?: number | null | undefined;
  carbs_g?: number | null | undefined;
  fat_g?: number | null | undefined;
};

export type WaterItem = { id: string; enteredValue: number; enteredUnit: "ml" | "fl_oz" | "cup_liquid"; ml: number };
