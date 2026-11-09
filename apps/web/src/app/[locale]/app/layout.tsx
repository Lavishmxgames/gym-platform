import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { loadShellPerson } from "@/lib/shell-person";

/**
 * Frame of every page under /app. It draws navigation and reads only the display name and the email for the avatar of the top bar:
 * it authorizes nothing. Each page asks for the signed in person and the database enforces row level security, see ADR 0007 and ADR 0014.
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const person = await loadShellPerson();
  return <AppShell person={person}>{children}</AppShell>;
}
