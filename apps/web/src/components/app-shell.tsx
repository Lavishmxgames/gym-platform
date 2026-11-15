import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { AccountMenu } from "@/components/account-menu";
import { AppNav } from "@/components/app-nav";
import { SectionName } from "@/components/section-name";
import { ShellColumn } from "@/components/shell-column";
import type { ShellPerson } from "@/lib/person-label";

/**
 * The frame of every page under /app: a sidebar from 1024 px, a top bar with the account menu, and a bottom navigation below 1024 px.
 * It draws navigation only and authorizes nothing: `person` is just a name for the avatar. Each page still asks for the person and the
 * database still enforces row level security. The pages keep their own `main` landmark (the skip link of the layout points at it), the
 * shell only surrounds it. `on-dark` gives the focus ring the light colour on the navy parts, and the top bar sets it by hand because it is navy only on a phone. The top bar is navy and 60 px on a phone
 * (the brand and the avatar) and light from 1024 px (the section name and the avatar with the name), see ADR 0019.
 */
export function AppShell({ children, person = null, nutritionOn = false }: { children: ReactNode; person?: ShellPerson | null; nutritionOn?: boolean }) {
  const t = useTranslations("AppShell");
  const labels = {
    today: t("nav.today"),
    programs: t("nav.programs"),
    progress: t("nav.progress"),
    checkIn: t("nav.checkIn"),
    nutrition: t("nav.nutrition"),
  };

  const topBar = (
    <header className="relative z-40 flex h-15 items-center justify-between gap-4 bg-navy px-4 text-surface lg:h-17 lg:border-b lg:border-gray/25 lg:bg-surface lg:px-12 lg:text-ink [--focus-ring:var(--color-surface)] lg:[--focus-ring:var(--color-focus)] lg:group-data-[surface=paper]/surface:bg-paper">
      <span className="font-display text-xl font-bold tracking-tight lg:hidden">{t("brand")}</span>
      <div className="hidden lg:flex">
        <SectionName labels={{ ...labels, account: t("nav.account") }} />
      </div>
      <AccountMenu person={person} />
    </header>
  );

  return (
    <div className="min-h-screen">
      <div className="on-dark hidden bg-navy p-5 text-surface lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col lg:gap-6 lg:overflow-y-auto">
        <span className="px-3 font-display text-2xl font-bold tracking-tight">{t("brand")}</span>
        <AppNav label={t("navLabel")} labels={labels} variant="sidebar" nutritionOn={nutritionOn} />
      </div>

      <ShellColumn topBar={topBar}>{children}</ShellColumn>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gray bg-surface px-2 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden">
        <AppNav label={t("navLabel")} labels={labels} variant="bottom" nutritionOn={nutritionOn} />
      </div>
    </div>
  );
}
