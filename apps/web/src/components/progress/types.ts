// What the Progress blocks receive. The page builds these from the database, the components only draw them.

/** A block that can fail on its own: the page draws an error state for it and the rest of the screen still works */
export type Loaded<T> = { ok: true; value: T } | { ok: false };

/** The small weight chart: geometry plus the same values as text. Only built with two or more weights. */
export type WeightTrendModel = {
  count: number;
  /** Lowest and highest weight of the window, with the unit */
  low: string;
  high: string;
  path: string;
  /** Empty when there are too many records for a dot each */
  dots: { day: string; x: number; y: number }[];
  /** Every weight as text, oldest first */
  rows: { day: string; text: string }[];
};

/** The latest weight as a value and its date, with the neutral chart of the last 90 days when there are two or more. `ago` is null when the date is in the future */
export type WeightModel = { value: string; day: string; ago: number | null; trend: WeightTrendModel | null };

export type MaxItem = { id: string; name: string; weight: string; day: string };
