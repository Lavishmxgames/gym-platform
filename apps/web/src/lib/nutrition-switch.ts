/**
 * The release switch of the whole nutrition feature (ADR 0029 addendum, issue 209). The pilot gates are not signed off (health review of the
 * copy, the low kcal note, the water flag), so nutrition ships OFF. It is read ONLY on the server, from `NUTRITION_ENABLED`, and never from a
 * `NEXT_PUBLIC_` variable, so it cannot be flipped from the browser and is not baked into a build. Off is the default: a missing variable, an empty
 * one and anything that is not the exact string "true" (no trimming, no case folding) are off. Off means: no block in My account, no navigation
 * entry, /app/nutrition and /app/nutrition/targets are 404, and every nutrition action refuses before it touches the database.
 * The switch is removed when the health reviewer signs off.
 */
export function nutritionFeatureEnabled(): boolean {
  return process.env.NUTRITION_ENABLED === "true";
}
