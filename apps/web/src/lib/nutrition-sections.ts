/**
 * The sections of nutrition (owner decision 9, ADR 0029): the log, my foods and the targets. This PR builds the shell and the targets. The log and
 * my foods are issue 210, so they are NOT in the list yet: a link to a page that does not exist is a dead link, and the navigation never shows
 * one. Issue 210 adds its entries here and the section control appears by itself, because it is drawn only when there is more than one.
 */
export const NUTRITION_SECTIONS = [{ id: "targets", href: "/app/nutrition/targets" }] as const;

export type NutritionSectionId = (typeof NUTRITION_SECTIONS)[number]["id"];

/** Where /app/nutrition sends a person who has nutrition on: the first section that exists */
export const NUTRITION_HOME_HREF = NUTRITION_SECTIONS[0].href;

/** The section a path belongs to, without the language. Null outside the sections */
export function currentNutritionSection(pathname: string): NutritionSectionId | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return NUTRITION_SECTIONS.find((section) => path === section.href || path.startsWith(`${section.href}/`))?.id ?? null;
}
