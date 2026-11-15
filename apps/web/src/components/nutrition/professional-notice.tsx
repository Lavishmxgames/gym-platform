import { useTranslations } from "next-intl";
import { InfoIcon } from "@/components/ui/icons";
import { Panel, panelTitleClass } from "@/components/ui/panel";

/** The neutral notice that points to professional help (ADR 0029). Plain text on a tinted card, no alarm icon, never a blocking dialog */
export function ProfessionalNotice() {
  const t = useTranslations("Nutrition");
  return (
    <Panel tone="tint" as="aside" aria-labelledby="nutrition-note-title">
      <h2 id="nutrition-note-title" className={`${panelTitleClass} flex items-center gap-3`}>
        <InfoIcon className="shrink-0" />
        {t("noteTitle")}
      </h2>
      <p className="text-base text-ink">{t("professionalNotice")}</p>
    </Panel>
  );
}
