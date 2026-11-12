import { getTranslations } from "next-intl/server";
import { ExerciseForm } from "@/components/exercises/exercise-form";
import { BackLink } from "@/components/ui/back-link";
import { Card } from "@/components/ui/card";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { redirect } from "@/i18n/navigation";
import { requireConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ locale: string }> };

/** Create an own exercise. Only the session is checked here, no data is read: the action sets the owner and checks everything again */
export default async function NewExercisePage({ params }: Props) {
  const { locale } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);
  const t = await getTranslations("Exercises.form");

  return (
    <Page>
      <div className="flex flex-col gap-2">
        <BackLink href="/app/programs/exercises">{t("back")}</BackLink>
        <PageHeader title={t("newTitle")} intro={t("newIntro")} />
      </div>
      <Card level="secondary" as="section" className="max-w-2xl">
        <ExerciseForm mode="create" cancelHref="/app/programs/exercises" />
      </Card>
    </Page>
  );
}
