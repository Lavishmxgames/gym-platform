import { formatWeight, prescribedLoadInUnit, type WeightUnit } from "@gym/shared";
import type { LineRow } from "@/lib/program-data";

/** Translator of the `Programs` namespace, kept loose so it works with the server and the test doubles. */
export type Translate = (key: string, values?: Record<string, string | number>) => string;

/** `5`, `5-8` or nothing, the number part of what a line prescribes. */
export function repsText(line: Pick<LineRow, "reps_min" | "reps_max">): string {
  if (line.reps_min === null) return "";
  return line.reps_min === line.reps_max || line.reps_max === null ? `${line.reps_min}` : `${line.reps_min}-${line.reps_max}`;
}

/** The target of the line with its measure: `5-8`, `30 s` or `20 m`, and "each side" when it is per side. */
export function targetText(line: Pick<LineRow, "reps_min" | "reps_max" | "measure" | "per_side">, t: Translate): string {
  const reps = repsText(line);
  if (!reps) return "";
  const value = t(`measureValue.${line.measure}`, { value: reps });
  return line.per_side ? `${value} ${t("perSide")}` : value;
}

/** What the line prescribes as a load, in the unit of the person. Null when it has none to show. */
export function loadText(line: LineRow, maxKg: number | null, unit: WeightUnit, t: Translate): string | null {
  let text: string | null = null;
  if (line.load_type === "percent_1rm" && line.percent_1rm !== null) {
    // A percent the database would refuse, or no recorded max, shows only the percent
    const load = prescribedLoadInUnit(line, maxKg, unit);
    text = load === null ? t("percentNoMax", { percent: line.percent_1rm }) : t("percentLoad", { percent: line.percent_1rm, weight: formatWeight(load, unit) });
  } else if (line.load_type === "fixed_kg" && line.fixed_kg !== null) {
    const load = prescribedLoadInUnit(line, null, unit);
    if (load !== null) text = formatWeight(load, unit);
  } else if (line.load_type === "rpe" && line.target_rpe !== null) {
    text = t("rpe", { rpe: line.target_rpe });
  } else if (line.load_type === "bodyweight") {
    text = t("bodyweight");
  }
  // How the load is read matters when it is not the plain total on the bar
  return text !== null && line.load_rule !== "total" ? `${text} (${t(`loadRules.${line.load_rule}`)})` : text;
}

/** The whole line as the program page shows it: sets of target, load and rest. */
export function prescriptionText(line: LineRow, maxKg: number | null, unit: WeightUnit, t: Translate): string {
  const parts: string[] = [];
  const target = targetText(line, t);
  if (line.sets !== null && target) parts.push(t("setsReps", { sets: line.sets, reps: target }));
  const load = loadText(line, maxKg, unit, t);
  if (load !== null) parts.push(load);
  if (line.rest_seconds !== null) parts.push(t("rest", { seconds: line.rest_seconds }));
  return parts.join(" · ");
}

/**
 * The weight to preload in the set form, in the unit of the person. It is a suggestion the person confirms or
 * changes, nothing is stored until they send the set. Only lines that prescribe a load give one.
 */
export function suggestedWeight(line: LineRow, maxKg: number | null, unit: WeightUnit): number | null {
  return prescribedLoadInUnit(line, maxKg, unit);
}
