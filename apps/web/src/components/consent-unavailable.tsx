import { useTranslations } from "next-intl";
import { signOutAction } from "@/app/actions/auth";
import { ConsentRetry } from "@/components/consent-retry";
import { Button } from "@/components/ui/button";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";

/**
 * Shown by the layout instead of the app when the consent state cannot be read (ADR 0021): the gate fails closed. It says what happened in
 * plain words, offers one filled retry and a way out. It draws no navigation and no data, and never shows the error itself.
 */
export function ConsentUnavailable() {
  const t = useTranslations("Consent");
  return (
    <Page>
      <PageHeader title={t("unavailableTitle")} intro={t("unavailableBody")} />
      <div role="alert" className="sr-only">
        {t("unavailableTitle")}
      </div>
      <div className="flex flex-col gap-4 sm:flex-row">
        <ConsentRetry label={t("retry")} />
        <form action={signOutAction} className="flex flex-col sm:flex-row">
          <Button type="submit" variant="secondary" className="max-sm:w-full">
            {t("signOut")}
          </Button>
        </form>
      </div>
    </Page>
  );
}
