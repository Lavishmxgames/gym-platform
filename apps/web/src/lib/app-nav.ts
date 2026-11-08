/**
 * The sections of the signed in area, in the order the navigation shows them. `href` is the route of the section and
 * `prefixes` are the routes that belong to it, so a page inside a section keeps its item marked as the current one.
 * Routes of the app (see ADR 0014): /app, /app/programs, /app/log, /app/progress, /app/maxes, /app/check-in,
 * /app/account and /app/settings. The log and the programs are both about routines, the maxes feed the progress.
 */
export const APP_NAV_ITEMS = [
  { id: "today", href: "/app", prefixes: [] },
  { id: "programs", href: "/app/programs", prefixes: ["/app/programs", "/app/log"] },
  { id: "progress", href: "/app/progress", prefixes: ["/app/progress", "/app/maxes"] },
  { id: "checkIn", href: "/app/check-in", prefixes: ["/app/check-in"] },
  { id: "account", href: "/app/account", prefixes: ["/app/account", "/app/settings"] },
] as const;

export type AppNavId = (typeof APP_NAV_ITEMS)[number]["id"];

/** The item that owns a path without the language (`/app/programs/123` is Routines). Null outside the area. */
export function currentNavId(pathname: string): AppNavId | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === "/app") return "today";
  for (const item of APP_NAV_ITEMS) {
    if (item.prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return item.id;
  }
  return null;
}
