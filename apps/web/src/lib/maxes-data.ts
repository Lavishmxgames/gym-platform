import { weightUnitSchema } from "@gym/shared";
import { z } from "zod";

/** Row of `one_rep_maxes` as the database returns it. Numbers arrive as numbers or as text, so they are coerced. */
export const maxRowSchema = z.object({
  id: z.uuid(),
  exercise_id: z.uuid(),
  value_kg: z.coerce.number(),
  entered_value: z.coerce.number().nullable(),
  entered_unit: weightUnitSchema.nullable(),
  bar_id: z.uuid().nullable(),
  measured_on: z.string(),
  source: z.enum(["test", "estimated", "manual"]),
  created_at: z.string(),
});

export type MaxRow = z.infer<typeof maxRowSchema>;
