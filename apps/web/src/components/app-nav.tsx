"use client";

import { Link, usePathname } from "@/i18n/navigation";
import { appNavItems, currentNavId, type AppNavId } from "@/lib/app-nav";

type Props = {
  /** Accessible name of the navigation landmark */
  label: string;
  labels: Record<AppNavId, string>;
  variant: "sidebar" | "bottom";
  /** The fifth entry exists only when nutrition is on (ADR 0029). Off is the default and draws no link */
  nutritionOn?: boolean;
};

// Decorative icons, the word beside each one is the name of the link. 24 px grid, drawn with strokes. The account icon is for the
// top bar and the menu, it is not an entry of the navigation
const ICONS: Record<AppNavId | "account", string> = {
  today: "M4 11l8-6 8 6v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z",
  programs: "M3 9v6M7 6v12M17 6v12M21 9v6M7 12h10",
  progress: "M4 19V9M10 19V5M16 19v-7M22 19H2",
  nutrition: "M4 12h16a8 8 0 0 1-16 0zM8 8h8",
  checkIn: "M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM8 12.5l2.7 2.7L16 9.5",
  account: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c1-4 4-6 8-6s7 2 8 6",
};

// Every link is at least 44 px tall (docs/accessibility.md). Current item: bold, a bar and a fill, never colour alone
const sidebarCurrent = "flex min-h-12 items-center gap-3 rounded-2xl border-l-4 border-sky bg-royal px-4 text-base font-semibold text-surface no-underline transition-colors";
const sidebarIdle = "flex min-h-12 items-center gap-3 rounded-2xl border-l-4 border-transparent px-4 text-base font-medium text-tint no-underline transition-colors hover:bg-royal hover:text-surface";
const bottomCurrent = "flex min-h-14 min-w-11 flex-1 flex-col items-center justify-center gap-1 rounded-xl bg-tint px-0.5 text-sm font-semibold whitespace-nowrap text-royal no-underline";
const bottomIdle = "flex min-h-14 min-w-11 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-0.5 text-sm font-medium whitespace-nowrap text-gray no-underline hover:bg-tint hover:text-royal";

/** A decorative icon of a section. The word beside it is the name */
export function NavIcon({ id, size = 20, strokeWidth = 2 }: { id: AppNavId | "account"; size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="shrink-0">
      <path d={ICONS[id]} />
    </svg>
  );
}

/**
 * The links of the app shell. It is a client component only to read the current path, which a server layout cannot see.
 * It holds no data of the person. The bar below 1024 px and the sidebar from there are the same list in two places, and
 * the stylesheet shows one of them, so assistive technology reads a single navigation.
 */
export function AppNav({ label, labels, variant, nutritionOn = false }: Props) {
  const current = currentNavId(usePathname());
  const sidebar = variant === "sidebar";
  return (
    <nav aria-label={label} className={sidebar ? "" : "w-full"}>
      <ul className={sidebar ? "flex flex-col gap-1.5" : "flex items-stretch justify-between gap-0.5"}>
        {appNavItems(nutritionOn).map((item) => {
          const isCurrent = item.id === current;
          return (
            <li key={item.id} className={sidebar ? "" : "flex flex-1"}>
              <Link href={item.href} aria-current={isCurrent ? "page" : undefined} className={sidebar ? (isCurrent ? sidebarCurrent : sidebarIdle) : isCurrent ? bottomCurrent : bottomIdle}>
                <NavIcon id={item.id} size={sidebar ? 20 : 22} strokeWidth={isCurrent ? 2.2 : 2} />
                {labels[item.id]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
