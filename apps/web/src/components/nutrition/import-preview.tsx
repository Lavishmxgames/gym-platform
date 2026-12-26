"use client";

import { NUTRITION_IMPORT_LIMITS, type NutritionImportPreview, type PreviewFood, type PreviewItem, type PreviewValues, type TargetValueKey } from "@gym/shared";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState, type Ref } from "react";
import { saveImportedMenuAction, saveImportedTargetsAction, type ImportIssueView, type ImportMenuState, type ImportTargetsState } from "@/app/actions/nutrition-import";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, helpClass, inputClass, selectClass } from "@/components/ui/field";
import { InfoIcon } from "@/components/ui/icons";
import { Panel, panelClass, panelTintClass, panelTitleClass } from "@/components/ui/panel";
import { TextLink } from "@/components/ui/text-link";
import { formatDay, weekdayName } from "@/lib/format";
import { LowTargetNote } from "./low-target-note";
import { useImportErrorText } from "./use-import-error-text";

const MAX_KB = Math.floor(NUTRITION_IMPORT_LIMITS.maxBytes / 1000);
/** Rows of foods drawn at a time: each row that needs an answer holds a list of the own foods, so a long file is drawn in pages */
const FOODS_PAGE = 20;

/** The problems of a file, each a line and a fixed sentence. The text of the file is never part of them */
export function ImportIssues({ issues, truncated = 0 }: { issues: readonly ImportIssueView[]; truncated?: number }) {
  const t = useTranslations("Nutrition.import");
  const errorText = useTranslations("Nutrition.import.errors");
  return (
    <>
      <FormMessage tone="error" role="alert">
        {t("errorCount", { count: issues.length + truncated })}
      </FormMessage>
      <ol className="flex flex-col gap-3">
        {issues.map((issue, index) => (
          <li key={`${issue.line ?? "none"}-${issue.code}-${index}`} className="rounded-2xl border border-gray/25 bg-surface p-4">
            <p className="text-sm font-semibold text-ink">{issue.line === null ? t("noLine") : t("lineLabel", { line: issue.line })}</p>
            <p className="mt-1 break-words text-base text-ink">{errorText(issue.code, { max: MAX_KB })}</p>
          </li>
        ))}
      </ol>
      {truncated > 0 ? <p className={helpClass}>{t("moreErrors", { count: truncated })}</p> : null}
    </>
  );
}

type Props = { preview: NutritionImportPreview; text: string; today: string; lastDay: string; headingRef: Ref<HTMLHeadingElement> };

/** The foods that still need an answer: unknown, ambiguous, or an own food that lacks the portion a line asks for */
const needsAnswer = (food: PreviewFood) => food.needsAnswer;

/**
 * The preview of a file and the two steps that save it (issue 211). Everything shown here is what the file says, in the order of the menu, with the
 * amounts as they were typed. There are no totals, no comparison with the targets and no percentages. The numbers the person hides never arrive here
 * (the server leaves them out) and the screen says so in words. The menu is saved as a draft in one step. The targets are a SEPARATE step, off by
 * default, with their own date. One filled button: the save of the menu (or the targets when the file has no menu).
 */
export function ImportPreview({ preview, text, today, lastDay, headingRef }: Props) {
  const t = useTranslations("Nutrition.import");
  const tn = useTranslations("Nutrition");
  const locale = useLocale();
  const sentence = useImportErrorText();
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [shownFoods, setShownFoods] = useState(FOODS_PAGE);
  const [useTargets, setUseTargets] = useState(false);
  const [validFrom, setValidFrom] = useState(today);
  const [menuState, menuAction, menuPending] = useActionState<ImportMenuState, FormData>(saveImportedMenuAction, {});
  const [targetsState, targetsAction, targetsPending] = useActionState<ImportTargetsState, FormData>(saveImportedTargetsAction, {});
  // The text of the file stays in the memory of the browser and goes with the form when it is sent: it is not copied into hidden fields of the page
  const menuGuard = useGuardedSubmit((data) => {
    data.set("file", text);
    data.set("decisions", JSON.stringify(decisions));
    menuAction(data);
  });
  const targetsGuard = useGuardedSubmit((data) => {
    data.set("file", text);
    targetsAction(data);
  });
  const menuStatus = useId();
  const targetsStatus = useId();
  const unresolvedId = useId();

  // The rows that need an answer come first, so none is hidden behind the button that shows more
  const orderedFoods = [...preview.foods].sort((a, b) => Number(b.needsAnswer) - Number(a.needsAnswer));
  const hasItems = preview.counts.items > 0;
  const hasTargets = preview.targets.length > 0;
  // A row whose numbers are all hidden cannot be used: the box is off and cannot be ticked until the matching flags are turned off (health reviewer decision 4)
  const blocked = preview.targetsBlocked;
  const blockedId = `${targetsStatus}-blocked`;
  // The key is the name of a food in the file, so it can be `constructor` or `__proto__`: only an own answer counts (issue 36, prompt injection review)
  const value = (food: PreviewFood) => (Object.hasOwn(choices, food.key) ? choices[food.key] : undefined) ?? (food.status === "new" && !food.portionProblem ? "create" : "");
  const unresolved = preview.foods.filter((food) => needsAnswer(food) && value(food) === "").length;

  // The answers of the person, by the name of the food. Nothing is sent for a food that has no answer: the server applies what the relation allows
  // No prototype, so a food named `__proto__` is an ordinary key and is sent like any other
  const decisions = Object.create(null) as Record<string, unknown>;
  for (const food of preview.foods) {
    const chosen = value(food);
    if (chosen === "create") decisions[food.key] = { action: "create" };
    else if (chosen === "text") decisions[food.key] = { action: "text" };
    else if (chosen.startsWith("use:")) decisions[food.key] = { action: "use", foodId: chosen.slice(4) };
  }

  const menuSaved = menuState.saved === true;
  const targetsSaved = targetsState.saved === true;
  const warnings = [hasItems && preview.counts.itemsWithoutAmount > 0 ? t("warnWithoutAmount", { count: preview.counts.itemsWithoutAmount }) : null, !hasItems ? t("warnNoMenu") : null, !hasTargets ? t("warnNoTargets") : null].filter((line): line is string => line !== null);

  return (
    <div className="flex flex-col gap-6">
      <Panel aria-labelledby="import-preview-title">
        <h2 id="import-preview-title" ref={headingRef} tabIndex={-1} className={panelTitleClass}>
          {t("previewTitle")}
        </h2>
        <p className={helpClass}>{t("previewIntro")}</p>
        <p className="break-words text-lg font-semibold text-ink">{preview.name}</p>
        {preview.notes ? <p className="break-words whitespace-pre-line text-base text-gray">{preview.notes}</p> : null}
        {preview.hidden.kcal || preview.hidden.macros || preview.hidden.water ? (
          <p className={`${panelTintClass} flex-row items-start gap-3 text-base`} role="note">
            <InfoIcon className="mt-1 shrink-0" />
            <span>{t("hiddenValues")}</span>
          </p>
        ) : null}
        {warnings.length > 0 ? (
          <div className="flex flex-col gap-2">
            <h3 className="text-base font-semibold text-royal">{t("warningsTitle")}</h3>
            <ul className="flex flex-col gap-2 text-base text-ink">
              {warnings.map((line) => (
                <li key={line} className="flex items-start gap-3">
                  <InfoIcon className="mt-1 shrink-0" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Panel>

      {hasTargets ? (
        <Panel aria-labelledby="import-targets-title">
          <h2 id="import-targets-title" className={panelTitleClass}>
            {t("targetsTitle")}
          </h2>
          <ul className="flex flex-col gap-3">
            {preview.targets.map((target, index) => (
              <li key={`${target.weekday ?? "all"}-${index}`} className="flex flex-col gap-1 rounded-2xl border border-gray/25 p-4">
                <p className="text-base font-semibold text-ink">{target.weekday === null ? tn("everyDay") : weekdayName(target.weekday, locale)}</p>
                <TargetValues values={target.values} allHidden={target.allHidden} />
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {preview.foods.length > 0 ? (
        <Panel aria-labelledby="import-foods-title">
          <h2 id="import-foods-title" className={panelTitleClass}>
            {t("foodsTitle")}
          </h2>
          <p className={helpClass}>{t("foodsHelp")}</p>
          <ul className="flex flex-col gap-4">
            {orderedFoods.slice(0, shownFoods).map((food) => (
              <FoodRow key={food.key} food={food} own={preview.ownChoices} chosen={value(food)} onChoose={(next) => setChoices((current) => ({ ...current, [food.key]: next }))} />
            ))}
          </ul>
          {orderedFoods.length > shownFoods ? (
            <>
              <p className={helpClass}>{t("foodsFirst", { count: FOODS_PAGE })}</p>
              <Button variant="secondary" onClick={() => setShownFoods((count) => count + FOODS_PAGE)} className="self-start">
                {t("moreFoods")}
              </Button>
            </>
          ) : null}
        </Panel>
      ) : null}

      {hasItems ? (
        <Panel aria-labelledby="import-menu-title">
          <h2 id="import-menu-title" className={panelTitleClass}>
            {t("menuTitle")}
          </h2>
          <p className={helpClass}>{t("menuSummary", { count: preview.counts.items })}</p>
          {preview.days.map((day, dayIndex) => (
            <section key={`${day.weekday ?? "all"}-${dayIndex}`} aria-labelledby={`import-day-${dayIndex}`} className="flex flex-col gap-3">
              <h3 id={`import-day-${dayIndex}`} className="text-lg font-bold text-ink">
                {day.weekday === null ? tn("everyDay") : weekdayName(day.weekday, locale)}
              </h3>
              {day.meals.map((meal, mealIndex) => (
                <div key={`${meal.meal}-${mealIndex}`} className="flex flex-col gap-2">
                  <h4 className="text-base font-semibold text-royal">{tn(`meals.${meal.meal as "breakfast"}`)}</h4>
                  <ul className="flex flex-col divide-y divide-gray/25 rounded-2xl border border-gray/25">
                    {meal.items.map((item, itemIndex) => (
                      <ItemRow key={itemIndex} item={item} />
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          ))}
        </Panel>
      ) : null}

      {hasItems ? (
        <form method="post" onSubmit={menuGuard.onSubmit} noValidate className={panelClass} aria-labelledby="import-save-title">
          <h2 id="import-save-title" className={panelTitleClass}>
            {t("saveMenuTitle")}
          </h2>
          <p className={helpClass}>{t("saveMenuHelp")}</p>
          {unresolved > 0 && !menuSaved ? (
            <p id={unresolvedId} role="status" className="text-base font-medium text-ink">
              {t("unresolved", { count: unresolved })}
            </p>
          ) : null}
          <div id={menuStatus} aria-live="polite" className="empty:hidden">
            {menuSaved ? <FormMessage tone="neutral" role="status" size="base">{t("menuSaved")}</FormMessage> : null}
            {menuState.error ? <FormMessage tone="error">{sentence(menuState.error)}</FormMessage> : null}
          </div>
          {menuState.issues && menuState.issues.length > 0 ? <ImportIssues issues={menuState.issues} /> : null}
          {menuSaved ? <TextLink href="/app/nutrition/menus">{tn("menus.title")}</TextLink> : null}
          {menuSaved ? null : (
            <Button type="submit" variant="primary" disabled={menuPending || !menuGuard.ready || unresolved > 0} aria-describedby={`${menuStatus}${unresolved > 0 ? ` ${unresolvedId}` : ""}`} className="disabled:opacity-60 max-sm:w-full sm:self-start">
              {t("saveMenu")}
            </Button>
          )}
        </form>
      ) : null}

      {hasTargets ? (
        <form method="post" onSubmit={targetsGuard.onSubmit} noValidate className={panelClass} aria-labelledby="import-targets-step-title">
          <h2 id="import-targets-step-title" className={panelTitleClass}>
            {t("targetsStepTitle")}
          </h2>
          <p className={helpClass}>{t("targetsStepHelp")}</p>
          <Field label={tn("validFrom")} help={tn("validFromHelp")} error={targetsState.fieldErrors?.validFrom ? tn(`errors.${targetsState.fieldErrors.validFrom}`) : undefined}>
            {(control) => <input {...control} name="validFrom" type="date" autoComplete="off" value={validFrom} min={today} max={lastDay} onChange={(event) => setValidFrom(event.target.value)} className={inputClass} />}
          </Field>
          <label className="flex items-start gap-3 text-base">
            <input type="checkbox" name="useTargets" value="on" checked={useTargets && !blocked} disabled={blocked} onChange={(event) => setUseTargets(event.target.checked)} autoComplete="off" aria-describedby={blocked ? `${targetsStatus}-help ${blockedId}` : `${targetsStatus}-help`} className="h-11 w-11 shrink-0 text-base accent-royal disabled:opacity-60" />
            <span className="pt-2.5 font-semibold">{t("useTargets", { date: formatDay(validFrom, locale) })}</span>
          </label>
          <p id={`${targetsStatus}-help`} className={helpClass}>
            {t("useTargetsHelp")}
          </p>
          {blocked ? (
            <p id={blockedId} className={`${panelTintClass} flex-row items-start gap-3 text-base`} role="note">
              <InfoIcon className="mt-1 shrink-0" />
              <span>
                {t("targetsBlocked")} <TextLink href="/app/account#nutrition">{tn("settingsLink")}</TextLink>
              </span>
            </p>
          ) : null}
          {/* The slot of the pilot gate (ADR 0029, owner decision 7) covers the import too: it draws nothing until the reviewer decides, and it never reads a hidden kcal */}
          <LowTargetNote kcal={preview.targets.reduce<number | null>((lowest, target) => (target.values.kcal !== undefined && (lowest === null || target.values.kcal < lowest) ? target.values.kcal : lowest), null)} />
          <p className={`${panelTintClass} flex-row items-start gap-3 text-base`}>
            <InfoIcon className="mt-1 shrink-0" />
            <span>{tn("replaceNote")}</span>
          </p>
          <div id={targetsStatus} aria-live="polite" className="empty:hidden">
            {targetsSaved ? <FormMessage tone="neutral" role="status" size="base">{t("targetsSaved", { date: formatDay(validFrom, locale) })}</FormMessage> : null}
            {targetsState.error && !targetsSaved && !targetsState.fieldErrors?.validFrom ? <FormMessage tone="error">{sentence(targetsState.error === "invalid_input" ? "invalid_file" : targetsState.error)}</FormMessage> : null}
          </div>
          {targetsSaved ? (
            <TextLink href="/app/nutrition/targets">{t("seeTargets")}</TextLink>
          ) : (
            <Button type="submit" variant={hasItems ? "secondary" : "primary"} disabled={!useTargets || blocked || targetsPending || !targetsGuard.ready} aria-describedby={targetsStatus} className="disabled:opacity-60 max-sm:w-full sm:self-start">
              {tn("saveTargets")}
            </Button>
          )}
        </form>
      ) : null}
    </div>
  );
}

const TARGET_KEYS: TargetValueKey[] = ["kcal", "proteinG", "carbsG", "fatG", "waterMl"];

/** The numbers of a row of targets that the person can see. A row whose numbers are all hidden says so in words */
function TargetValues({ values, allHidden }: { values: Partial<Record<TargetValueKey, number>>; allHidden: boolean }) {
  const t = useTranslations("Nutrition.import");
  const tn = useTranslations("Nutrition");
  const format = useFormatter();
  if (allHidden) return <p className={helpClass}>{t("targetRowHidden")}</p>;
  const number = (n: number) => format.number(n, { maximumFractionDigits: 2 });
  const parts = TARGET_KEYS.filter((key) => values[key] !== undefined).map((key) => {
    const n = number(values[key] as number);
    if (key === "kcal") return tn("valueKcal", { value: n });
    if (key === "waterMl") return `${tn("values.waterMl")} ${tn("valueMl", { value: n })}`;
    return `${tn(`values.${key}`)} ${tn("valueGrams", { value: n })}`;
  });
  return <p className="text-base text-ink">{parts.join(", ")}</p>;
}

/** The visible values of a food or a line, as plain words in one line */
function valuesText(values: PreviewValues, per100: boolean, format: ReturnType<typeof useFormatter>, tn: ReturnType<typeof useTranslations>, t: ReturnType<typeof useTranslations>): string {
  const number = (n: number) => format.number(n, { maximumFractionDigits: 2 });
  const parts: string[] = [];
  if (values.kcal !== undefined) parts.push(tn("valueKcal", { value: number(values.kcal) }));
  if (values.proteinG !== undefined) parts.push(t("itemProtein", { value: number(values.proteinG) }));
  if (values.carbsG !== undefined) parts.push(t("itemCarbs", { value: number(values.carbsG) }));
  if (values.fatG !== undefined) parts.push(t("itemFat", { value: number(values.fatG) }));
  return per100 && parts.length > 0 ? t("valuesPer100", { values: parts.join(", ") }) : parts.join(", ");
}

function FoodRow({ food, own, chosen, onChoose }: { food: PreviewFood; own: { id: string; name: string }[]; chosen: string; onChoose: (next: string) => void }) {
  const t = useTranslations("Nutrition.import");
  const tn = useTranslations("Nutrition");
  const format = useFormatter();
  const status =
    food.portionProblem ? t("foodPortionMissing") : food.status === "new" ? t("foodNew") : food.status === "own" ? t("foodOwn", { name: food.matchedName ?? "" }) : food.status === "ambiguous" ? t("foodAmbiguous") : t("foodUnknown");
  const answers = needsAnswer(food) || food.status === "new";
  const portions = food.portions.map((portion) => `${portion.label} ${tn("valueGrams", { value: format.number(portion.grams, { maximumFractionDigits: 2 }) })}`).join(", ");
  const values = valuesText(food.values, true, format, tn, t);
  const labelled = needsAnswer(food) && chosen === "";
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-2xl border border-gray/25 p-4">
      <p className="break-words text-base font-semibold text-ink">{food.name}</p>
      <p className="text-sm text-gray">
        {status}. {t("foodUses", { count: food.uses })}
      </p>
      {food.usesOwnValues ? <p className="text-sm text-gray">{t("foodOwnValues")}</p> : null}
      {portions ? <p className="break-words text-sm text-gray">{t("portionsLine", { list: portions })}</p> : null}
      {values ? <p className="text-sm text-gray">{values}</p> : null}
      {answers ? (
        <Field label={t("foodChoiceLabel", { name: food.name })} help={chosen === "text" ? t("textHelp") : undefined}>
          {(control) => (
            <select {...control} value={chosen} onChange={(event) => onChoose(event.target.value)} aria-required={labelled ? true : undefined} className={selectClass}>
              {needsAnswer(food) ? <option value="">{t("choiceChoose")}</option> : null}
              {food.status === "new" && !food.portionProblem ? <option value="create">{t("choiceCreate")}</option> : null}
              <option value="text">{t("choiceText")}</option>
              {needsAnswer(food) ? own.map((choice) => <option key={choice.id} value={`use:${choice.id}`}>{t("choiceUse", { name: choice.name })}</option>) : null}
            </select>
          )}
        </Field>
      ) : null}
    </li>
  );
}

function ItemRow({ item }: { item: PreviewItem }) {
  const t = useTranslations("Nutrition.import");
  const tn = useTranslations("Nutrition");
  const format = useFormatter();
  const amount = item.amount
    ? item.amount.unit === "portion"
      ? t("amountPortion", { value: format.number(item.amount.value, { maximumFractionDigits: 3 }), label: item.amount.portion ?? "" })
      : `${format.number(item.amount.value, { maximumFractionDigits: 3 })} ${tn(item.amount.unit === "cup_liquid" ? "units.cup_liquid_short" : (`units.${item.amount.unit}` as "units.g"))}`
    : t("amountNone");
  const values = valuesText(item.values, false, format, tn, t);
  return (
    <li className="flex min-w-0 flex-col gap-1 p-4">
      <p className="break-words text-base font-semibold text-ink">{item.name}</p>
      <p className="break-words text-base text-ink">{amount}</p>
      {values ? <p className="text-sm text-gray">{values}</p> : null}
      {item.notes ? <p className="break-words whitespace-pre-line text-sm text-gray">{item.notes}</p> : null}
    </li>
  );
}
