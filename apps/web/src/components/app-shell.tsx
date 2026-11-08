import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { signOutAction } from "@/app/actions/auth";
import { AppNav } from "@/components/app-nav";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

const settingsLink = "inline-flex min-h-11 items-center gap-2 text-base font-medium text-tint no-underline hover:text-surface";

/**
 * The frame of every page under /app: a sidebar from 1024 px and a top bar plus a bottom navigation below that. It
 * reads no data and does not authorize anything. Each page still asks for the person and the database still enforces
 * row level security. The pages keep their own `main` landmark (the skip link of the layout points at it), the shell
 * only surrounds it. `on-dark` gives the focus ring the light colour on the navy parts.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const t = useTranslations("AppShell");
  const labels = {
    today: t("nav.today"),
    programs: t("nav.programs"),
    progress: t("nav.progress"),
    checkIn: t("nav.checkIn"),
    account: t("nav.account"),
  };

  return (
    <div className="min-h-screen">
      <div className="on-dark hidden bg-navy p-5 text-surface lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col lg:justify-between lg:gap-6 lg:overflow-y-auto">
        <div className="flex flex-col gap-7">
          <span className="px-3 font-display text-2xl font-bold tracking-tight">{t("brand")}</span>
          <AppNav label={t("navLabel")} labels={labels} variant="sidebar" />
        </div>
        <div className="flex flex-col gap-3 px-1">
          <Link href="/app/settings" className={settingsLink}>
            {t("settings")}
          </Link>
          <LocaleSwitcher />
          <form action={signOutAction}>
            <Button type="submit" variant="outline">
              {t("signOut")}
            </Button>
          </form>
        </div>
      </div>

      <header className="on-dark flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-navy px-4 py-2 text-surface lg:hidden">
        <span className="font-display text-xl font-bold tracking-tight">{t("brand")}</span>
        <div className="flex flex-wrap items-center gap-x-4">
          <Link href="/app/settings" className={settingsLink}>
            {t("settings")}
          </Link>
          <LocaleSwitcher />
          <form action={signOutAction}>
            <Button type="submit" variant="outline">
              {t("signOut")}
            </Button>
          </form>
        </div>
      </header>

      <div className="min-w-0 pb-24 lg:pb-0 lg:pl-64">{children}</div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gray bg-surface px-2 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden">
        <AppNav label={t("navLabel")} labels={labels} variant="bottom" />
      </div>
    </div>
  );
}
