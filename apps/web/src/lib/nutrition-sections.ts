/**
 * The sections of nutrition (owner decision 9, ADR 0029): the log, the menus, my foods and the targets, in the order of the section control (issue 212 added the menus). Issue 209 built the
 * shell and the targets, issue 210 added the log and my foods. Each entry is a page that exists: a link to a page that does not exist is a dead link,
 * and the navigation never shows one. The section control is drawn only when there is more than one section.
 */
export const NUTRITION_SECTIONS = [
  { id: "log", href: "/app/nutrition/log" },
  { id: "menus", href: "/app/nutrition/menus" },
  { id: "foods", href: "/app/nutrition/foods" },
  { id: "targets", href: "/app/nutrition/targets" },
] as const;

export type NutritionSectionId = (typeof NUTRITION_SECTIONS)[number]["id"];

/** Where /app/nutrition sends a person who has nutrition on: the first section that exists, the log */
export const NUTRITION_HOME_HREF = NUTRITION_SECTIONS[0].href;

/** The section a path belongs to, without the language. Null outside the sections */
export function currentNutritionSection(pathname: string): NutritionSectionId | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return NUTRITION_SECTIONS.find((section) => path === section.href || path.startsWith(`${section.href}/`))?.id ?? null;
}
