import { EXERCISE_LIBRARY, parseExerciseListQuery } from "@gym/shared";
import { getTranslations } from "next-intl/server";
import { ExerciseFilters, ExerciseResults } from "@/components/exercises/exercise-list";
import type { ExerciseList } from "@/components/exercises/types";
import { RoutinesNav } from "@/components/programs/routines-nav";
import { Button } from "@/components/ui/button";
import { CheckIcon } from "@/components/ui/icons";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { redirect } from "@/i18n/navigation";
import { traceBlock } from "@/lib/block-trace";
import { buildExerciseList, LIST_COLUMNS, listRowSchema } from "@/lib/exercise-library";
import { requireConsent } from "@/lib/consent-gate";
import { createClient } from "@/lib/supabase/server";
import { z } from "zod";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * Routines, Exercises: the public library and the own exercises of the person. The query string is read with whitelists and
 * ranges (`parseExerciseListQuery`), a bad value falls back to its default. Origin, category and equipment narrow the read
 * with the client filters of the Supabase library and the search text is never part of a query: the rows are read with a limit
 * and compared in code, ignoring case and accents. Row level security shows only public exercises and the own ones, and the rows
 * are checked again in code. The list is one block: when it fails it is an error state with a retry link, never an empty list.
 */
export default async function ExercisesPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const query = parseExerciseListQuery(await searchParams);
  const deleted = (await searchParams).deleted === "1";

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }
  await requireConsent(locale);
  const userId = auth.user.id;

  let select = supabase.from("exercises").select(LIST_COLUMNS);
  if (query.origin === "public") select = select.eq("is_public", true);
  if (query.origin === "own") select = select.eq("is_public", false).eq("created_by", userId);
  if (query.category) select = select.eq("category", query.category);
  if (query.equipment) select = select.eq("equipment", query.equipment);
  const result = await select.order("slug").limit(EXERCISE_LIBRARY.readLimit);

  const parsed = result.error ? null : z.array(listRowSchema).safeParse(result.data ?? []);
  if (result.error) traceBlock("exercise-list", result.error);
  else if (parsed && !parsed.success) traceBlock("exercise-list", { code: "invalid_shape" });
  const list: ExerciseList = parsed?.success ? { ok: true, value: buildExerciseList(parsed.data, userId, locale, query) } : { ok: false };

  const t = await getTranslations("Exercises");

  return (
    <Page>
      <PageHeader
        title={t("title")}
        intro={t("intro")}
        action={
          <Button href="/app/programs/exercises/new">
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true" focusable="false" className="mr-2 shrink-0">
              <path d="M9 3.5v11M3.5 9h11" />
            </svg>
            {t("newExercise")}
          </Button>
        }
      />
      <RoutinesNav current="exercises" />
      {deleted ? (
        <p role="status" className="flex items-start gap-2 text-base font-medium text-success">
          <CheckIcon className="mt-0.5" />
          {t("deleted")}
        </p>
      ) : null}
      <ExerciseFilters query={query} />
      <ExerciseResults list={list} query={query} />
    </Page>
  );
}
