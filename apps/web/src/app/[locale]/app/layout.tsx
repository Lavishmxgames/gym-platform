import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";

/**
 * Frame of every page under /app. It only draws navigation: it reads nothing about the person and authorizes nothing.
 * Each page asks for the signed in person and the database enforces row level security, see ADR 0007 and ADR 0014.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
