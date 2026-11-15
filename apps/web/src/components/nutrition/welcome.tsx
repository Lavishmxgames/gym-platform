import { useTranslations } from "next-intl";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, panelTitleClass } from "@/components/ui/panel";
import { TextLink } from "@/components/ui/text-link";
import { ProfessionalNotice } from "./professional-notice";
import { WelcomeForm } from "./welcome-form";

const bullet = "flex gap-3 text-base text-ink before:mt-2.5 before:size-1.5 before:shrink-0 before:rounded-full before:bg-royal";

/**
 * The welcome screen (s1, owner decisions 1 and 2): short and neutral, with what is saved, who sees it, what it does not do, the notice that
 * points to professional help, and one filled button. It is reached only from My account, nothing else links to it, and it reads nothing
 * from the nutrition tables. Turning on is a decision of the person, it is never offered again by the app.
 */
export function NutritionWelcome() {
  const t = useTranslations("Nutrition");
  return (
    <Page>
      <PageHeader title={t("title")} intro={t("welcomeIntro")} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Panel aria-labelledby="nutrition-saved-title">
            <h2 id="nutrition-saved-title" className={panelTitleClass}>
              {t("welcomeSavedTitle")}
            </h2>
            <ul className="flex flex-col gap-3">
              {(["notes", "targets"] as const).map((item) => (
                <li key={item} className={bullet}>
                  {t(`welcomeSaved.${item}`)}
                </li>
              ))}
            </ul>
          </Panel>
          <Panel aria-labelledby="nutrition-who-title">
            <h2 id="nutrition-who-title" className={panelTitleClass}>
              {t("whoSeesTitle")}
            </h2>
            <p className="text-base text-ink">{t("whoSees")}</p>
          </Panel>
          <Panel aria-labelledby="nutrition-does-not-title">
            <h2 id="nutrition-does-not-title" className={panelTitleClass}>
              {t("doesNotTitle")}
            </h2>
            <p className="text-base text-ink">{t("doesNot")}</p>
          </Panel>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <ProfessionalNotice />
          <Panel aria-labelledby="nutrition-decide-title">
            <h2 id="nutrition-decide-title" className={panelTitleClass}>
              {t("decideTitle")}
            </h2>
            <p className="text-base text-gray">{t("decideBody")}</p>
            <WelcomeForm />
            <TextLink href="/privacy" className="self-start">
              {t("privacyLink")}
            </TextLink>
          </Panel>
        </div>
      </div>
    </Page>
  );
}
