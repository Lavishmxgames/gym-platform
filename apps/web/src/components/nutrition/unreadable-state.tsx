import { useTranslations } from "next-intl";
import { InfoIcon } from "@/components/ui/icons";
import { Button } from "@/components/ui/button";
import { Panel, panelTitleClass } from "@/components/ui/panel";

/** The safe state when the preferences cannot be read (s10c, ADR 0030): nothing about nutrition is shown or read, and the person can try again */
export function UnreadableState({ retryHref }: { retryHref: string }) {
  const t = useTranslations("Nutrition");
  return (
    <Panel tone="tint" aria-labelledby="nutrition-unreadable-title" role="status">
      <h2 id="nutrition-unreadable-title" className={`${panelTitleClass} flex items-start gap-3`}>
        <InfoIcon className="mt-1 shrink-0" />
        {t("unreadableTitle")}
      </h2>
      <p className="text-base text-ink">{t("unreadableBody")}</p>
      <Button href={retryHref} variant="secondary" className="self-start">
        {t("retry")}
      </Button>
    </Panel>
  );
}
