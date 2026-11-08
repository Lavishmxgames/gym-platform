import { getTranslations } from "next-intl/server";
import { deleteProgramAction } from "@/app/actions/programs";
import { ProgramForm } from "@/components/program-form";
import { Button } from "@/components/ui/button";
import { ProgramStatus } from "@/components/program-status";
import { Link, redirect } from "@/i18n/navigation";
import { formatDay } from "@/lib/format";
import { programRowSchema } from "@/lib/program-data";
import { createClient } from "@/lib/supabase/server";
import { parseRows } from "@/lib/workout-data";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string }>;
};

/**
 * Training programs of the signed in person. The query is limited to the own rows: a coach with consent can read
 * the programs of a client through row level security, and those are not listed here as if they were theirs.
 */
export default async function ProgramsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { error } = await searchParams;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect({ href: "/login", locale });
    return null;
  }

  const result = await supabase
    .from("programs")
    .select("id, name, goal, status, origin, created_at, starts_on, ends_on")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(100);
  // A failed query is an outage, an empty list would invite the person to create the program again
  if (result.error) throw new Error("programs unavailable");
  const programs = parseRows(programRowSchema, result.data);

  const t = await getTranslations("Programs");

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="text-sm text-neutral-600">{t("intro")}</p>
      {error === "delete_failed" ? <p className="text-sm text-red-800">{t("errors.delete_failed")}</p> : null}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">{t("listTitle")}</h2>
        {programs.length === 0 ? (
          <p className="text-sm text-neutral-600">{t("empty")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {programs.map((program) => (
              <li key={program.id} className="flex items-center justify-between gap-2 rounded border border-neutral-200 px-4 py-3">
                <div className="flex flex-col">
                  <Link href={`/app/programs/${program.id}`} className="inline-flex min-h-11 items-center font-medium underline">
                    {program.name}
                  </Link>
                  <ProgramStatus status={program.status}>{t(`status.${program.status}`)}</ProgramStatus>
                  <span className="text-xs text-neutral-600">
                    {program.starts_on ? `${t("activation.startLabel", { date: formatDay(program.starts_on, locale) })} · ` : ""}
                    {formatDay(program.created_at.slice(0, 10), locale)}
                  </span>
                </div>
                <details className="text-xs">
                  <summary className="inline-flex min-h-11 cursor-pointer items-center underline" aria-label={t("deleteProgramNamed", { name: program.name })}>
                    {t("delete")}
                  </summary>
                  <form action={deleteProgramAction} className="mt-2 flex flex-col gap-1">
                    <p>{t("deleteWarning")}</p>
                    <input type="hidden" name="programId" value={program.id} />
                    <button type="submit" className="min-h-11 rounded border border-red-700 px-3 py-2 text-red-800">
                      {t("confirmDelete", { name: program.name })}
                    </button>
                  </form>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">{t("createTitle")}</h2>
        <ProgramForm />
      </section>

      <section className="flex flex-col gap-3">
        <Button href="/app/programs/import" variant="secondary" className="self-start">
          {t("importRoutine")}
        </Button>
      </section>

      <Link href="/app" className="inline-flex min-h-11 items-center text-sm underline">
        {t("back")}
      </Link>
    </main>
  );
}
