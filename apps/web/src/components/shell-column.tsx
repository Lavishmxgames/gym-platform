"use client";

import type { ReactNode } from "react";
import { usePathname } from "@/i18n/navigation";
import { isAccountPath } from "@/lib/app-nav";

/**
 * The content column of the shell: the top bar and the page. On the account route only, the column turns white (the token
 * `paper`) and the top bar follows through the `surface` data attribute, while the sidebar and the bottom bar stay navy.
 * It reads the path, which a server layout cannot see, and nothing else.
 */
export function ShellColumn({ topBar, children }: { topBar: ReactNode; children: ReactNode }) {
  const surface = isAccountPath(usePathname()) ? "paper" : "stone";
  return (
    <div data-surface={surface} className="group/surface min-h-screen min-w-0 pb-24 data-[surface=paper]:bg-paper lg:pb-0 lg:pl-64">
      {topBar}
      {children}
    </div>
  );
}
