import type { MenuStatus } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { ProgramStatus } from "@/components/program-status";
import { Link } from "@/i18n/navigation";
import { menuDatesText } from "@/lib/nutrition-menu-dates";

export type MenuListItem = { id: string; name: string; status: MenuStatus; startsOn: string | null; endsOn: string | null };

/**
 * The saved menus, newest first: the name opens the menu, the state is told with an icon AND a word (a pencil for a draft, a play arrow for the active
 * one, a check for a finished one, as the programs do) and the dates in words. There is no count of lines, no total and no ranking
 */
export function MenuList({ menus }: { menus: MenuListItem[] }) {
  const t = useTranslations("Nutrition.menus");
  const locale = useLocale();
  return (
    <ul aria-label={t("listLabel")} className="flex flex-col">
      {menus.map((menu) => {
        const when = menuDatesText((key, values) => t(key, values), locale, menu);
        return (
          <li key={menu.id} className="flex flex-col gap-2 border-b border-gray/25 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="text-base font-semibold break-words text-ink">{menu.name}</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <ProgramStatus status={menu.status}>{t(`status.${menu.status}`)}</ProgramStatus>
                {when ? <p className="text-sm text-gray">{when}</p> : null}
              </div>
            </div>
            <Link href={`/app/nutrition/menus/${menu.id}`} aria-label={t("openAria", { name: menu.name })} className="inline-flex min-h-11 min-w-11 items-center font-semibold text-royal underline underline-offset-4 hover:text-ink">
              {t("open")}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
