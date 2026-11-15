/**
 * The sections of the signed in area, in the order the navigation shows them. `href` is the route of the section and
 * `prefixes` are the routes that belong to it, so a page inside a section keeps its item marked as the current one.
 * Routes of the app (see ADR 0014): /app, /app/programs, /app/log, /app/progress, /app/maxes, /app/check-in
 * and /app/account. The log and the programs are both about routines, the maxes feed the progress. My account is not a
 * section of the navigation: it opens from the avatar menu of the top bar (issue 136), and `/app/settings` redirects to it.
 */
export const APP_NAV_ITEMS = [
  { id: "today", href: "/app", prefixes: [] },
  { id: "programs", href: "/app/programs", prefixes: ["/app/programs", "/app/log"] },
  { id: "progress", href: "/app/progress", prefixes: ["/app/progress", "/app/maxes"] },
  { id: "checkIn", href: "/app/check-in", prefixes: ["/app/check-in"] },
] as const;

/**
 * The fifth entry, drawn ONLY when nutrition is on (issue 209, ADR 0029): off means no link anywhere, My account is the only door. It is not
 * part of APP_NAV_ITEMS so a caller cannot draw it by looping over the list by mistake. Use `appNavItems(nutritionOn)`.
 */
export const NUTRITION_NAV_ITEM = { id: "nutrition", href: "/app/nutrition", prefixes: ["/app/nutrition"] } as const;

export type AppNavId = (typeof APP_NAV_ITEMS)[number]["id"] | typeof NUTRITION_NAV_ITEM.id;

export type AppNavItem = { id: AppNavId; href: string; prefixes: readonly string[] };

/** The entries of the navigation: the four sections, and nutrition at the end only when the person turned it on */
export function appNavItems(nutritionOn: boolean): readonly AppNavItem[] {
  return nutritionOn ? [...APP_NAV_ITEMS, NUTRITION_NAV_ITEM] : APP_NAV_ITEMS;
}

/** The item that owns a path without the language (`/app/programs/123` is Routines). Null outside the area. */
export function currentNavId(pathname: string): AppNavId | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === "/app") return "today";
  for (const item of [...APP_NAV_ITEMS, NUTRITION_NAV_ITEM] as readonly AppNavItem[]) {
    if (item.prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return item.id;
  }
  return null;
}

/** My account, the page of the avatar menu. It lives under /app/account, and the old /app/settings still counts while it redirects */
export function isAccountPath(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return ["/app/account", "/app/settings"].some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/** The name the top bar shows: a section of the navigation, or the account page, or nothing outside the area */
export function currentSectionId(pathname: string): AppNavId | "account" | null {
  return isAccountPath(pathname) ? "account" : currentNavId(pathname);
}
