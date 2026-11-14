import { useTranslations } from "next-intl";
import { deleteExerciseAction, mergeExerciseAction } from "@/app/actions/exercises";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, selectClass } from "@/components/ui/field";
import { AlertIcon, TrashIcon } from "@/components/ui/icons";
import { Link } from "@/i18n/navigation";
import { usageBlocksDelete } from "@/lib/exercise-library";
import { FigureSlot } from "./exercise-list";
import { equipmentText, muscleText } from "./labels";
import type { ExerciseDetailModel, ExerciseUsageModel } from "./types";

/** The place for the animated figure of issue 48: a quiet dashed box with a person and the words, no photograph and no invented image */
export function FigurePlaceholder() {
  const t = useTranslations("Exercises.detail");
  return (
    <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-[28px] border-2 border-dashed border-gray bg-tint p-6 text-center text-navy">
      <FigureSlot size="large" />
      <p className="text-card font-semibold">{t("figureTitle")}</p>
      <p className="max-w-prose text-sm">{t("figureText")}</p>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-gray/25 py-3 first:pt-0 last:border-b-0 last:pb-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
      <dt className="shrink-0 text-sm text-gray">{label}</dt>
      <dd className="min-w-0 text-base font-semibold text-ink [overflow-wrap:anywhere] sm:text-right">{children}</dd>
    </div>
  );
}

/** The facts of an exercise: both names, description, category, muscles, equipment and the default bar. Empty values say so in words */
export function ExerciseFacts({ detail }: { detail: ExerciseDetailModel }) {
  const t = useTranslations("Exercises");
  const td = useTranslations("Exercises.detail");
  const tc = useTranslations("Exercises.category");
  const tf = useTranslations("Exercises.form");
  const none = td("none");
  return (
    <Card level="secondary" as="div">
      <dl className="flex flex-col">
        <Row label={td("nameEs")}>{detail.nameEs ?? none}</Row>
        <Row label={td("nameEn")}>{detail.nameEn ?? none}</Row>
        <Row label={td("category")}>{tc.has(detail.category) ? tc(detail.category) : detail.category}</Row>
        <Row label={td("muscles")}>{detail.muscles.length > 0 ? detail.muscles.map((muscle) => muscleText(t, muscle)).join(", ") : none}</Row>
        <Row label={td("equipment")}>{detail.equipment ? equipmentText(t, detail.equipment) : none}</Row>
        <Row label={td("defaultMeasure")}>{detail.defaultMeasure && tf.has(`measure.${detail.defaultMeasure}`) ? tf(`measure.${detail.defaultMeasure}`) : none}</Row>
        <Row label={td("defaultLoadRule")}>{detail.defaultLoadRule && tf.has(`loadRule.${detail.defaultLoadRule}`) ? tf(`loadRule.${detail.defaultLoadRule}`) : none}</Row>
        {detail.bar ? <Row label={td("bar")}>{detail.bar.weight ? td("barValue", { name: detail.bar.name, weight: detail.bar.weight }) : td("barNoWeight", { name: detail.bar.name })}</Row> : null}
      </dl>
    </Card>
  );
}

/** Where the exercise is used: the routines by name, or a plain line saying it is in none. A failed block says so and keeps the rest of the page */
export function ExerciseUsage({ usage, id }: { usage: ExerciseUsageModel | null; id: string }) {
  const t = useTranslations("Exercises.detail");
  if (usage === null) {
    return (
      <p role="alert" className="text-base text-ink">
        {t("usageError")}
      </p>
    );
  }
  // The history link needs the usage count: when it failed (usage is null) the function returned above and no link shows
  const history =
    usage.sets > 0 ? (
      <Button href={`/app/progress/${id}`} variant="secondary" className="self-start">
        {t("seeHistory")}
      </Button>
    ) : null;
  if (usage.lines === 0 || (usage.routines !== null && usage.routines.length === 0)) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-base text-gray">{t("usageNone")}</p>
        {history}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 border-t border-gray/25 text-gray">
        <p className="pt-3 text-sm">{t("lines", { count: usage.lines })}</p>
        {usage.routines ? (
          <ul aria-label={t("usageRoutines")}>
            {usage.routines.map((routine) => (
              <li key={routine.id} className="border-b border-gray/25">
                <Link href={`/app/programs/${routine.id}`} className="flex min-h-11 items-center justify-between gap-3 px-1 font-semibold text-ink">
                  <span className="[overflow-wrap:anywhere]">{routine.name}</span>
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="shrink-0 text-gray">
                    <path d="M6 3.5L10.5 8 6 12.5" />
                  </svg>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {history}
    </div>
  );
}

/**
 * Merge into a public exercise (issue 163, ADR 0023). The same pattern as Delete: a native `details`, a POST form with no client
 * JavaScript and the confirmation in the form. The summary is an outlined control and the submit is outlined too, no filled button.
 * It says what moves, what stays as it was and what is lost (the own names), so nobody merges by surprise.
 */
function MergeExercise({ id, options }: { id: string; options: { id: string; name: string }[] | null }) {
  const t = useTranslations("Exercises.detail");
  if (options === null || options.length === 0) {
    return <p className="max-w-prose text-base text-gray">{t("mergeUnavailable")}</p>;
  }
  return (
    <details className="group">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center justify-center rounded-full border-2 border-royal px-6 text-center font-semibold text-royal hover:bg-royal hover:text-surface [&::-webkit-details-marker]:hidden">
        <span className="group-open:hidden">{t("merge")}</span>
        <span className="hidden group-open:inline">{t("cancel")}</span>
      </summary>
      <div className="mt-3 flex flex-col items-start gap-3">
        <p className="max-w-prose text-base text-ink">{t("mergeIntro")}</p>
        <ul className="list-disc pl-6 text-base text-ink">
          <li>{t("mergeMoves")}</li>
          <li>{t("mergeKeeps")}</li>
          <li>{t("mergeLoses")}</li>
          <li>{t("mergeConflict")}</li>
        </ul>
        <form action={mergeExerciseAction} className="flex w-full max-w-md flex-col items-start gap-3">
          <input type="hidden" name="exerciseId" value={id} />
          <input type="hidden" name="confirm" value="yes" />
          <Field label={t("mergeTarget")}>
            {(control) => (
              <select {...control} name="targetId" required defaultValue="" className={selectClass}>
                <option value="" disabled>
                  {t("mergePlaceholder")}
                </option>
                {options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <p className="flex items-start gap-2 text-base font-semibold text-ink">
            <AlertIcon className="mt-0.5 text-danger" />
            {t("mergeUndo")}
          </p>
          <Button type="submit" variant="secondary">
            {t("mergeConfirm")}
          </Button>
        </form>
      </div>
    </details>
  );
}

/**
 * The actions of an own exercise: Edit as an outlined link and Delete as an outlined control, never filled (one filled button per
 * screen, ADR 0014). Delete is a POST form with no client JavaScript: a native `details` opens the question with Yes, and the form
 * carries `confirm=yes`. An exercise that is in use shows why it cannot be deleted instead of the control, and the server checks
 * again. `usage` is null when it could not be read: nothing can be deleted then. `mergeOptions` are the public exercises the
 * own one can be merged into, null when they could not be read (the merge is then not offered, the rest of the page stays).
 */
export function OwnActions({ id, usage, mergeOptions }: { id: string; usage: ExerciseUsageModel | null; mergeOptions: { id: string; name: string }[] | null }) {
  const t = useTranslations("Exercises.detail");
  const blocked = usage !== null && usageBlocksDelete(usage);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3">
        <Button href={`/app/programs/exercises/${id}/edit`} variant="secondary">
          {t("edit")}
        </Button>
      </div>
      <MergeExercise id={id} options={mergeOptions} />
      {usage === null ? null : blocked ? (
        <div className="flex flex-col gap-2 text-base text-ink">
          <p>{t("deleteBlocked")}</p>
          <ul className="list-disc pl-6">
            {usage.lines > 0 ? <li>{t("lines", { count: usage.lines })}</li> : null}
            {usage.sets > 0 ? <li>{t("sets", { count: usage.sets })}</li> : null}
            {usage.maxes > 0 ? <li>{t("maxes", { count: usage.maxes })}</li> : null}
            {usage.prescriptions > 0 ? <li>{t("prescriptions", { count: usage.prescriptions })}</li> : null}
          </ul>
        </div>
      ) : (
        <details className="group">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center justify-center rounded-full border-2 border-danger px-6 text-center font-semibold text-danger hover:bg-danger hover:text-surface [&::-webkit-details-marker]:hidden">
            <TrashIcon className="mr-2.5 group-open:hidden" />
            <span className="group-open:hidden">{t("delete")}</span>
            <span className="hidden group-open:inline">{t("cancel")}</span>
          </summary>
          <div className="mt-3 flex flex-col items-start gap-3">
            <p className="max-w-prose text-base text-ink">{t("deleteQuestion")}</p>
            <form action={deleteExerciseAction}>
              <input type="hidden" name="exerciseId" value={id} />
              <input type="hidden" name="confirm" value="yes" />
              <Button type="submit" variant="danger">
                {t("deleteConfirm")}
              </Button>
            </form>
          </div>
        </details>
      )}
    </div>
  );
}
