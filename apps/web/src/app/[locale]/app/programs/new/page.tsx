import { getTranslations } from "next-intl/server";
import { ProgramForm } from "@/components/program-form";
import { BackLink } from "@/components/ui/back-link";
import { Card } from "@/components/ui/card";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { TextLink } from "@/components/ui/text-link";
import { redirect } from "@/i18n/navigation";
import { requireConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ locale: string }> };

/**
 * Create a program. It lives on its own page so the list stays short: the list shows the programs, this page shows the form.
 * The action is the same `createProgramAction` as before (templates included), and it opens the program it created.
 * No data is read here, only the session is checked, a private page never relies on the proxy alone.
 */
export default async function NewProgramPage({ params }: Props) {
  const { locale } = await params;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);

  const t = await getTranslations("Programs.new");

  return (
    <Page>
      <div className="flex flex-col gap-2">
        <BackLink href="/app/programs">{t("back")}</BackLink>
        <PageHeader title={t("title")} intro={t("intro")} />
      </div>
      <Card level="secondary" as="section" className="max-w-2xl">
        <ProgramForm />
      </Card>
      <p className="text-base text-gray">
        {t("importHint")} <TextLink href="/app/programs/import">{t("import")}</TextLink>
      </p>
    </Page>
  );
}
