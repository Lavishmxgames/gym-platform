import { getTranslations } from "next-intl/server";
import { signOutAction } from "@/app/actions/auth";
import { EraseForm, ExportForm } from "@/components/account-data-forms";
import { ConsentForm } from "@/components/consent-form";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { AccountCard } from "@/components/ui/account-card";
import { Button } from "@/components/ui/button";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";

// A closed block inside a card: its summary looks like the outline button, 44 px tall
const summaryClass = "flex min-h-11 w-full cursor-pointer list-none items-center rounded-full border-2 border-royal px-6 font-semibold text-royal no-underline hover:bg-royal hover:text-surface sm:w-auto sm:self-start [&::-webkit-details-marker]:hidden";

/** The content of the consent screen (issue 176, ADR 0021), apart from the page so the states of the page can be told from the markup */
export async function ConsentScreen() {
  const t = await getTranslations("Consent");

  return (
    <Page>
      <div className="flex justify-end">
        <LocaleSwitcher />
      </div>
      <PageHeader title={t("title")} intro={t("intro")} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <AccountCard id="consent" title={t("noticeTitle")}>
          <ConsentForm />
        </AccountCard>

        <AccountCard id="leave" title={t("leaveTitle")}>
          <p className="text-base text-gray">{t("leaveBody")}</p>
          <form action={signOutAction} className="flex flex-col sm:flex-row">
            <Button type="submit" variant="secondary" className="max-sm:w-full">
              {t("signOut")}
            </Button>
          </form>
          <details className="group flex flex-col gap-5">
            <summary className={summaryClass}>{t("leaveManage")}</summary>
            <div className="flex flex-col gap-8 pt-5">
              <ExportForm />
              <EraseForm />
            </div>
          </details>
        </AccountCard>
      </div>
    </Page>
  );
}
