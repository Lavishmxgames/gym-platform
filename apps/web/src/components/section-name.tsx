"use client";

import { usePathname } from "@/i18n/navigation";
import { currentSectionId, type AppNavId } from "@/lib/app-nav";
import { NavIcon } from "./app-nav";

/**
 * The name of the section in the light top bar, from 1024 px. It says where you are, it is not a link and not a heading:
 * the one h1 stays in the page. It reads the path, which a server layout cannot see. Outside the known sections it shows nothing.
 */
export function SectionName({ labels }: { labels: Record<AppNavId | "account", string> }) {
  const id = currentSectionId(usePathname());
  if (!id) return <span />;
  return (
    <span className="flex min-h-11 items-center gap-2.5 text-base font-semibold text-ink">
      <NavIcon id={id} size={20} />
      {labels[id]}
    </span>
  );
}
