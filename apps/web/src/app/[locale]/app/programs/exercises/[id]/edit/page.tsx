import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ExerciseForm } from "@/components/exercises/exercise-form";
import { BackLink } from "@/components/ui/back-link";
import { Card } from "@/components/ui/card";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { redirect } from "@/i18n/navigation";
import { DETAIL_COLUMNS, detailRowSchema, isOwn } from "@/lib/exercise-library";
import { requireConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ locale: string; id: string }> };

/**
 * Edit an own exercise. A public exercise goes back to its read only page, and an exercise that is not visible, or that belongs to
 * someone else, is a 404. The action checks the owner again, this page is only the form.
 */
export default async function EditExercisePage({ params }: Props) {
  const { locale, id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);

  const result = await supabase.from("exercises").select(DETAIL_COLUMNS).eq("id", id).maybeSingle();
  if (result.error) throw new Error("exercise unavailable");
  const row = detailRowSchema.safeParse(result.data);
  if (!row.success) notFound();
  if (row.data.is_public) {
    redirect({ href: `/app/programs/exercises/${id}`, locale });
    return null;
  }
  if (!isOwn(row.data, auth.user.id)) notFound();

  const byLocale = (code: string) => row.data.exercise_translations.find((entry) => entry.locale === code);
  const t = await getTranslations("Exercises.form");

  return (
    <Page>
      <div className="flex flex-col gap-2">
        <BackLink href={`/app/programs/exercises/${id}`}>{t("back")}</BackLink>
        <PageHeader title={t("editTitle")} intro={t("editIntro")} />
      </div>
      <Card level="secondary" as="section" className="max-w-2xl">
        <ExerciseForm
          mode="edit"
          cancelHref={`/app/programs/exercises/${id}`}
          values={{
            id,
            nameEs: byLocale("es")?.name ?? "",
            nameEn: byLocale("en")?.name ?? "",
            descriptionEs: byLocale("es")?.description ?? "",
            descriptionEn: byLocale("en")?.description ?? "",
            category: row.data.category,
            equipment: row.data.equipment ?? "",
            defaultMeasure: row.data.default_measure ?? "",
            defaultLoadRule: row.data.default_load_rule ?? "",
          }}
        />
      </Card>
    </Page>
  );
}
