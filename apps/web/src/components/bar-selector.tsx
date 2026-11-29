import { displayBarWeight, formatWeight, resolveBarLoad, type WeightMode, type WeightUnit } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useId } from "react";
import type { BarOption } from "@/components/set-form";
import { FormMessage, helpClass, labelClass } from "@/components/ui/field";
import { CheckIcon } from "@/components/ui/icons";

// The bar selector of the set form and the max form (issue 195). Two native radio groups, so the values travel with the form
// whether or not the summary below them is drawn: `weightMode` (total or plates) and `barId` (a bar, or empty for no bar).
// A radio looks like a button: 44 px tall, an outline of the gray token and, when chosen, the navy fill, a bold word AND a check
// icon, so the choice never depends on colour alone (surface on navy 15.07 to 1, ink on surface 16.88 to 1). The real input is
// visually hidden but stays in the tab order, arrows move inside a group and the focus ring is drawn on the button.
const optionClass =
  "group relative flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-full border-[1.5px] border-gray bg-surface px-4 py-2 text-center text-base text-ink has-checked:border-navy has-checked:bg-navy has-checked:font-semibold has-checked:text-surface has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus";
// The number and its unit never split across two lines on a narrow screen
const NBSP = "\u00a0";
const markClass = "hidden group-has-checked:inline";

/** Names of the bars the database ships. A bar made by a person keeps the name they gave it. */
const SYSTEM_BARS: Record<string, string> = {
  "Olympic bar": "olympic",
  "Women olympic bar": "women",
  "Technique bar": "technique",
  "EZ curl bar": "ezCurl",
  "Trap bar": "trap",
};

export function useBarName() {
  const t = useTranslations("BarSelector");
  return (name: string) => {
    const key = SYSTEM_BARS[name];
    return key ? t(`names.${key}`) : name;
  };
}

type Props = {
  bars: BarOption[];
  unit: WeightUnit;
  mode: WeightMode;
  onModeChange: (mode: WeightMode) => void;
  barId: string;
  onBarChange: (barId: string) => void;
  /** Id of the element that explains the mode, so the group points at it */
  helpId: string;
};

export function BarSelector({ bars, unit, mode, onModeChange, barId, onBarChange, helpId }: Props) {
  const t = useTranslations("BarSelector");
  const barName = useBarName();
  const barHelpId = useId();
  // A bar that is not in the list (for example one that was removed) is shown as no bar, never as a blank choice
  const chosen = bars.some((bar) => bar.id === barId) ? barId : "";

  return (
    <div className="flex flex-col gap-5">
      <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={helpId}>
        <legend className={`${labelClass} mb-2`}>{t("modeLegend")}</legend>
        <div className="grid grid-cols-2 gap-2">
          {(["total", "plates"] as const).map((option) => (
            <label key={option} className={optionClass}>
              <input type="radio" name="weightMode" value={option} checked={mode === option} onChange={() => onModeChange(option)} autoComplete="off" className="sr-only" />
              <CheckIcon className={markClass} />
              <span className="min-w-0">{t(`mode.${option}`)}</span>
            </label>
          ))}
        </div>
        <p id={helpId} className={helpClass}>
          {t(`modeHelp.${mode}`)}
        </p>
      </fieldset>

      <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={barHelpId}>
        <legend className={`${labelClass} mb-2`}>{t("barLegend")}</legend>
        <div className="flex flex-wrap gap-2">
          <label className={optionClass}>
            <input type="radio" name="barId" value="" checked={chosen === ""} onChange={() => onBarChange("")} autoComplete="off" className="sr-only" />
            <CheckIcon className={markClass} />
            <span className="min-w-0">{t("noBar")}</span>
          </label>
          {bars.map((bar) => (
            <label key={bar.id} className={optionClass}>
              <input type="radio" name="barId" value={bar.id} checked={chosen === bar.id} onChange={() => onBarChange(bar.id)} autoComplete="off" className="sr-only" />
              <CheckIcon className={markClass} />
              <span className="min-w-0 break-words">{`${barName(bar.name)} ${formatWeight(displayBarWeight(bar.weightKg, unit), unit).replace(" ", NBSP)}`}</span>
            </label>
          ))}
        </div>
        <p id={barHelpId} className={helpClass}>
          {t("barHelp")}
        </p>
      </fieldset>
    </div>
  );
}

type SummaryProps = {
  id: string;
  /** The text in the weight field, as typed */
  typed: string;
  unit: WeightUnit;
  mode: WeightMode;
  bars: BarOption[];
  barId: string;
  /** The form is for a bodyweight line, where an empty weight is allowed */
  emptyAllowed?: boolean;
  /** Add the plates per side to the same live region, so there is a single region to announce */
  perSide?: boolean;
};

/**
 * The live line under the weight: "Total 100 kg = 80 kg of plates + 20 kg of bar". It reads the same helper the server uses, so
 * what the person sees is what is stored. A total lighter than the bar is a problem in words with an icon. It is a polite live
 * region, so a screen reader hears the total after each change.
 */
export function BarSummary({ id, typed, unit, mode, bars, barId, emptyAllowed = false, perSide = false }: SummaryProps) {
  const t = useTranslations("BarSelector");
  const log = useTranslations("Log");
  const bar = bars.find((candidate) => candidate.id === barId) ?? null;
  const number = Number(typed);
  const hasNumber = typed.trim() !== "" && Number.isFinite(number);
  const result = hasNumber ? resolveBarLoad({ typed: number, unit, mode, barKg: bar ? bar.weightKg : null }) : null;

  let content = null;
  if (result?.ok) {
    const { load } = result;
    const total = formatWeight(load.total, unit);
    content = (
      <>
        <p className="text-base text-ink">
          {bar ? t("summary", { total, plates: formatWeight(load.plates, unit), bar: formatWeight(load.bar, unit) }) : t("summaryNoBar", { total })}
        </p>
        {perSide && bar ? <p className={helpClass}>{log("platesPerSide", { weight: formatWeight(load.plates / 2, unit) })}</p> : null}
      </>
    );
  } else if (result && result.error === "weight_below_bar") {
    content = <FormMessage tone="error">{t("belowBar")}</FormMessage>;
  } else if (result && result.error === "plates_required") {
    content = <FormMessage tone="error">{t("platesRequired")}</FormMessage>;
  } else if (result && number > 0) {
    content = <FormMessage tone="error">{t("tooHeavy")}</FormMessage>;
  } else if (!(emptyAllowed && !hasNumber)) {
    content = <p className={helpClass}>{t("summaryEmpty")}</p>;
  }

  // With nothing to say (an optional weight left empty) it takes no room, and stays in the page to announce the next total
  return (
    <div id={id} aria-live="polite" className="flex min-h-6 flex-col gap-1 rounded-2xl bg-tint px-4 py-3 empty:-mt-4 empty:min-h-0 empty:bg-transparent empty:p-0">
      {content}
    </div>
  );
}
