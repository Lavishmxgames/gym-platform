import { useTranslations } from "next-intl";
import { ChevronIcon } from "@/components/ui/icons";
import { summaryLinkClass, TextLink } from "@/components/ui/text-link";
import { ProfessionalNotice } from "./professional-notice";

/**
 * The foot of every nutrition screen (owner decision 5): the help of the space and a link to the hide settings in My account. The settings
 * live in My account and here as a plain link, so hiding calories is never more than one step away.
 */
export function NutritionFooter() {
  const t = useTranslations("Nutrition");
  return (
    <footer className="flex flex-col items-start gap-2 border-t border-gray/25 pt-6">
      <details className="group flex w-full flex-col gap-4">
        <summary className={`${summaryLinkClass} list-none self-start [&::-webkit-details-marker]:hidden`}>
          {t("aboutLink")}
          <ChevronIcon className="ml-1.5 group-open:rotate-180" />
        </summary>
        <ProfessionalNotice />
      </details>
      <TextLink href="/app/account#nutrition">{t("settingsLink")}</TextLink>
    </footer>
  );
}
