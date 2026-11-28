import { barInUnit, barKgForUnit } from "./bar-load";
import { displayWeight, fromKg, roundTo, type WeightUnit } from "./weight";

// Where the weight field starts from when it comes from what the person logged before (issue 313). It only decides what the form shows,
// the person confirms or changes it and nothing is stored until they send the set.

/** The load of one performed set, as `set_logs` keeps it. The load is the total, the bar included. */
export type LoggedLoad = {
  loadKg: number;
  /** Null for a set with no bar, and for a set whose bar was removed afterwards (`barKg` then stays above zero) */
  barId: string | null;
  barKg: number | null;
  enteredValue: number | null;
  enteredUnit: WeightUnit | null;
};

type Bar = { id: string; weightKg: number };

const SAME_KG = 0.001;

/** True when the bar still weighs what the set saved: as the table stores it, or as the nominal pounds of a standard bar (45 lb is 20.412 kg). */
function sameWeight(bar: Bar, savedKg: number): boolean {
  return Math.abs(bar.weightKg - savedKg) < SAME_KG || Math.abs(barKgForUnit(bar.weightKg, "lb") - savedKg) < SAME_KG;
}

/**
 * The TOTAL to start from, in the unit of the person, and the bar to start with (empty for no bar).
 *
 * The number is what was typed when it was typed in this unit, else the load converted and rounded to plate steps.
 * The bar is the one of the set. Rounding to another unit can fall a little under that bar (a bare 20 kg bar is 44 lb, its bar is
 * 45 lb), so the total is never less than the bar. A bar that is gone, or that weighs something else now, is replaced by the usual bar
 * of the line only when that bar fits under the total: the total is never raised to fit another bar.
 */
export function startFromLoggedLoad(logged: LoggedLoad, unit: WeightUnit, bars: readonly Bar[], usualBarId: string): { weight: number; barId: string } {
  const entered = logged.enteredValue !== null && logged.enteredUnit !== null ? { value: logged.enteredValue, unit: logged.enteredUnit } : undefined;
  // A load too small for the plate steps would round to zero, which the form reads as "no weight"
  const weight = displayWeight(logged.loadKg, unit, entered) || roundTo(fromKg(logged.loadKg, unit), 0.001);

  const savedBarKg = logged.barKg ?? 0;
  if (savedBarKg <= 0) return { weight, barId: "" };
  const own = bars.find((bar) => bar.id === logged.barId);
  if (own && sameWeight(own, savedBarKg)) {
    // Rounded up to three decimals, so a bar with a long conversion is still covered
    return { weight: Math.max(weight, Math.ceil(barInUnit(own.weightKg, unit) * 1000) / 1000), barId: own.id };
  }
  const usual = bars.find((bar) => bar.id === usualBarId);
  return { weight, barId: usual && barInUnit(usual.weightKg, unit) <= weight ? usual.id : "" };
}
