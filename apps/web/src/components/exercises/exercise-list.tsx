import type { ExerciseListQuery } from "@gym/shared";
import { exerciseCategories, exerciseEquipmentIds, exerciseMuscleIds } from "@gym/shared";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { BlockError } from "@/components/ui/block-error";
import { Card } from "@/components/ui/card";
import { selectClass, inputClass, labelClass } from "@/components/ui/field";
import { Link } from "@/i18n/navigation";
import { listHref, type ExerciseListItem } from "@/lib/exercise-library";
import { equipmentText, muscleText } from "./labels";
import type { ExerciseList } from "./types";

const origins = ["all", "public", "own"] as const;

/** The quiet mark of an exercise the person owns. The only chip of the list: public is the rule and needs no mark */
export function OwnChip({ className = "" }: { className?: string }) {
  const t = useTranslations("Exercises");
  return (
    <span className={`inline-flex min-h-7 items-center gap-1.5 self-start whitespace-nowrap rounded-full border-[1.5px] border-royal px-3 text-sm font-semibold text-royal ${className}`}>
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="shrink-0">
        <circle cx="8" cy="5.5" r="2.5" />
        <path d="M3 13.5c.6-2.6 2.5-3.8 5-3.8s4.4 1.2 5 3.8" />
      </svg>
      {t("own")}
    </span>
  );
}

/** The room kept for the figure of the exercise (issue 48). A dashed square with a person, decorative: it says nothing a screen reader needs */
export function FigureSlot({ size = "small" }: { size?: "small" | "large" }) {
  return (
    <span aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-2xl border-[1.5px] border-dashed border-gray bg-tint text-navy ${size === "large" ? "size-24" : "size-14"}`}>
      <svg width={size === "large" ? 40 : 24} height={size === "large" ? 40 : 24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">
        <circle cx="12" cy="5" r="2.5" />
        <path d="M12 8v6M6 10.5h12M12 14l-3.5 6.5M12 14l3.5 6.5" />
      </svg>
    </span>
  );
}

const chip = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full border-2 px-5 font-semibold no-underline";

/**
 * Search and filters. It is a plain GET form: the search text, the category and the equipment travel in the address, so the list
 * works without client JavaScript and every state can be linked. The origin is a row of links that keep the rest of the filters.
 * The search button is outlined, never filled: the one filled button of the screen is New exercise in the header.
 */
export function ExerciseFilters({ query }: { query: ExerciseListQuery }) {
  const t = useTranslations("Exercises");
  const tc = useTranslations("Exercises.category");
  const te = useTranslations("Exercises");
  return (
    <div className="flex flex-col gap-4">
      <form method="get" role="search" className="flex flex-col gap-4">
        {query.origin !== "all" ? <input type="hidden" name="origin" value={query.origin} /> : null}
        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor="exercise-search" className={labelClass}>
            {t("search.label")}
          </label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input id="exercise-search" name="q" type="search" defaultValue={query.q} maxLength={80} autoComplete="off" aria-describedby="exercise-search-help" className={`${inputClass} sm:flex-1`} />
            <Button type="submit" variant="secondary">
              {t("search.button")}
            </Button>
          </div>
          <p id="exercise-search-help" className="text-sm text-gray">
            {t("search.help")}
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="exercise-category" className={labelClass}>
              {t("search.category")}
            </label>
            <select id="exercise-category" name="category" defaultValue={query.category ?? ""} className={selectClass}>
              <option value="">{t("search.anyCategory")}</option>
              {exerciseCategories.map((category) => (
                <option key={category} value={category}>
                  {tc(category)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="exercise-equipment" className={labelClass}>
              {t("search.equipment")}
            </label>
            <select id="exercise-equipment" name="equipment" defaultValue={query.equipment ?? ""} className={selectClass}>
              <option value="">{t("search.anyEquipment")}</option>
              {exerciseEquipmentIds.map((id) => (
                <option key={id} value={id}>
                  {equipmentText(te, id)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="exercise-muscle" className={labelClass}>
              {t("search.muscle")}
            </label>
            <select id="exercise-muscle" name="muscle" defaultValue={query.muscle ?? ""} className={selectClass}>
              <option value="">{t("search.anyMuscle")}</option>
              {exerciseMuscleIds.map((id) => (
                <option key={id} value={id}>
                  {muscleText(te, id)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </form>
      <nav aria-label={t("search.originLabel")}>
        <ul className="flex flex-wrap gap-2">
          {origins.map((origin) => (
            <li key={origin}>
              <Link href={listHref(query, { origin })} aria-current={query.origin === origin ? "page" : undefined} className={`${chip} ${query.origin === origin ? "border-navy bg-navy text-surface hover:text-surface" : "border-navy bg-surface text-ink"}`}>
                {query.origin === origin ? (
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="shrink-0">
                    <path d="M3 8.5l3.2 3L13 4.5" />
                  </svg>
                ) : null}
                {t(`origin.${origin}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

function Row({ item }: { item: ExerciseListItem }) {
  const t = useTranslations("Exercises");
  const tc = useTranslations("Exercises.category");
  const detail = [tc.has(item.category) ? tc(item.category) : item.category, item.equipment ? equipmentText(t, item.equipment) : null].filter(Boolean).join(" · ");
  const muscles = item.muscles.slice(0, 2).map((muscle) => muscleText(t, muscle)).join(", ");
  return (
    <li className="border-b border-gray/25 last:border-b-0">
      <Link href={`/app/programs/exercises/${item.id}`} className="flex min-h-18 items-center gap-4 rounded-2xl px-2 py-3 text-ink no-underline hover:bg-tint">
        <FigureSlot />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-row font-semibold [overflow-wrap:anywhere]">{item.name}</span>
          <span className="text-sm text-gray">
            {detail}
            {muscles ? <span className="sr-only sm:not-sr-only sm:inline">{` · ${muscles}`}</span> : null}
          </span>
          {item.own ? <OwnChip className="mt-1.5" /> : null}
        </span>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="shrink-0 text-gray">
          <path d="M7.5 4.5L13 10l-5.5 5.5" />
        </svg>
      </Link>
    </li>
  );
}

function Pagination({ query, page, pages }: { query: ExerciseListQuery; page: number; pages: number }) {
  const t = useTranslations("Exercises.pagination");
  if (pages <= 1) return null;
  const link = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border-2 border-royal px-5 font-semibold text-royal no-underline";
  return (
    <nav aria-label={t("label")} className="flex flex-wrap items-center justify-between gap-3">
      {page > 1 ? (
        <Link href={listHref(query, { page: page - 1 })} rel="prev" className={link}>
          {t("previous")}
        </Link>
      ) : (
        <span />
      )}
      <p className="text-base text-gray">{t("pageOf", { page, pages })}</p>
      {page < pages ? (
        <Link href={listHref(query, { page: page + 1 })} rel="next" className={link}>
          {t("next")}
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

/** The result of a search: the count, the rows with the room for a figure, the pages. A failed read is an error state, never an empty list */
export function ExerciseResults({ list, query }: { list: ExerciseList; query: ExerciseListQuery }) {
  const t = useTranslations("Exercises");
  if (!list.ok) return <BlockError message={t("error")} retry={t("retry")} href={listHref(query, { page: query.page })} />;
  const model = list.value;
  const filtered = query.q !== "" || query.category !== null || query.equipment !== null || query.muscle !== null;

  if (model.total === 0) {
    const noOwn = query.origin === "own" && !filtered;
    return (
      <div className="flex flex-col gap-4">
        {model.truncated ? <p className="text-base text-ink">{t("truncated")}</p> : null}
        <div className="flex flex-col items-start gap-3 rounded-3xl border-2 border-dashed border-gray p-5 sm:p-6">
          <h2 className="text-card font-semibold text-ink">{noOwn ? t("noOwnTitle") : t("noResultsTitle")}</h2>
          <p className="max-w-prose text-base text-gray">{noOwn ? t("noOwnText") : t("noResultsText")}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Button href="/app/programs/exercises/new" variant="secondary">
              {t("createOwn")}
            </Button>
            {filtered || query.origin !== "all" ? (
              <Link href="/app/programs/exercises" className="inline-flex min-h-11 items-center font-semibold text-royal">
                {t("clearFilters")}
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  return (
    <section aria-labelledby="exercise-results-count" className="flex flex-col gap-4">
      {model.truncated ? <p className="text-base text-ink">{t("truncated")}</p> : null}
      <Card level="secondary" className="gap-2 p-3 sm:p-4">
        <p id="exercise-results-count" role="status" className="px-2 text-sm text-gray">
          {t("results", { count: model.total })}
        </p>
        <ul>
          {model.items.map((item) => (
            <Row key={item.id} item={item} />
          ))}
        </ul>
      </Card>
      <Pagination query={query} page={model.page} pages={model.pages} />
    </section>
  );
}
