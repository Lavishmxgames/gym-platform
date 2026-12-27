import type { ChartPoint } from "./chart";
import type { LoadRule, PrescriptionMeasure } from "./program";
import { estimateOneRepMaxKg } from "./strength";
import { displayWeight, fromKg, roundTo, type WeightUnit } from "./weight";

// History of the PERFORMED sets of one exercise. Nothing here reads the prescription. How the load is read (total,
// per dumbbell, added to body weight) and whether it is per side are stored on each set when it is logged
// (`set_logs.load_rule` and `set_logs.per_side`), because the same number of kilograms means different things.

/**
 * How the load of a set is read. `unknown` is only a legacy set, logged before the rule was stored and without a line
 * to copy it from (migration 0016 could not backfill it): it is not guessed as total. Such sets get no estimate and no volume.
 */
export type HistoryLoadRule = LoadRule | "unknown";

/** One performed set with the context needed to read it. `loadRule` and `perSide` are the ones stored on the set, `unknown` and both sides for a legacy set. */
export type HistorySet = {
  id: string;
  /** Calendar day of the workout, YYYY-MM-DD */
  day: string;
  /** Moment the set was saved, to order sets of one day */
  createdAt: string;
  setNumber: number;
  measure: PrescriptionMeasure;
  /** What `measure` counts: repetitions, seconds or meters */
  reps: number | null;
  /** The time of a distance, only on a set in meters that saved it */
  durationSeconds?: number | null;
  loadKg: number | null;
  enteredValue: number | null;
  enteredUnit: WeightUnit | null;
  rpe: number | null;
  loadRule: HistoryLoadRule;
  perSide: boolean;
};

/**
 * Seconds per kilometer of a set that saved a distance and its time, to the nearest second. Null for any other set. It is only
 * shown: no record, comparison or judgement comes from it (ADR 0050).
 */
export function paceSecondsPerKm(set: Pick<HistorySet, "measure" | "reps" | "durationSeconds">): number | null {
  if (set.measure !== "meters" || !set.reps || !set.durationSeconds) return null;
  return Math.round((set.durationSeconds * 1000) / set.reps);
}

/** A 1RM estimate only means something for repetitions with a load that is lifted as a whole. Not for time, distance, body weight or a sled. */
export function e1rmApplies(measure: PrescriptionMeasure, loadRule: HistoryLoadRule): boolean {
  return measure === "reps" && (loadRule === "total" || loadRule === "per_dumbbell" || loadRule === "combined");
}

/** Estimated one rep max of a set in kilograms, under the same rule of the load. Null when it does not apply. */
export function setE1rmKg(set: Pick<HistorySet, "measure" | "loadRule" | "loadKg" | "reps">): number | null {
  if (!e1rmApplies(set.measure, set.loadRule) || set.loadKg === null || set.reps === null) return null;
  return estimateOneRepMaxKg(set.loadKg, set.reps);
}

/** Load times repetitions, in kilograms. Only repetitions with a load have a volume, 45 seconds at 20 kg is not 900. */
export function setVolumeKg(set: Pick<HistorySet, "measure" | "loadRule" | "loadKg" | "reps">): number | null {
  // Without the rule the load cannot be read: 40 kg may be one dumbbell or two
  if (set.loadRule === "unknown" || set.measure !== "reps" || set.loadKg === null || set.loadKg <= 0 || set.reps === null) return null;
  return roundTo(set.loadKg * set.reps, 0.001);
}

/** Positive when `a` is the better set: the heavier one, then more repetitions. For time and distance, the longer one, then the heavier. */
export function compareSets(a: HistorySet, b: HistorySet): number {
  const byLoad = (a.loadKg ?? 0) - (b.loadKg ?? 0);
  const byValue = (a.reps ?? 0) - (b.reps ?? 0);
  if (a.measure === "reps") return byLoad !== 0 ? byLoad : byValue;
  return byValue !== 0 ? byValue : byLoad;
}

export type Session = {
  day: string;
  setCount: number;
  /** Best set of the day by `compareSets` */
  topSet: HistorySet;
  /** Best estimated one rep max of the day, kilograms */
  e1rmKg: number | null;
  /** The set behind `e1rmKg` */
  e1rmSet: HistorySet | null;
  /** Sum of load times repetitions of the day, kilograms. Null when no set has one */
  volumeKg: number | null;
  /** Largest repetitions, seconds or meters of one set that day */
  bestValue: number;
};

export type Records = {
  /** Best set ever by `compareSets` */
  topSet: { set: HistorySet; day: string };
  bestE1rm: { kg: number; set: HistorySet; day: string } | null;
  bestVolume: { kg: number; day: string } | null;
};

/** Sets that are read the same way, so their numbers can be compared and charted together. */
export type Variant = {
  key: string;
  measure: PrescriptionMeasure;
  loadRule: HistoryLoadRule;
  perSide: boolean;
  setCount: number;
  /** Every set of the variant, oldest first */
  sets: HistorySet[];
  /** One entry per day, oldest first */
  sessions: Session[];
  records: Records;
};

function summarize(day: string, sets: readonly HistorySet[]): Session {
  let topSet = sets[0]!;
  let e1rm: number | null = null;
  let e1rmSet: HistorySet | null = null;
  let volume: number | null = null;
  let bestValue = 0;
  for (const set of sets) {
    if (compareSets(set, topSet) > 0) topSet = set;
    const estimate = setE1rmKg(set);
    if (estimate !== null && (e1rm === null || estimate > e1rm)) {
      e1rm = estimate;
      e1rmSet = set;
    }
    const setVolume = setVolumeKg(set);
    if (setVolume !== null) volume = roundTo((volume ?? 0) + setVolume, 0.001);
    bestValue = Math.max(bestValue, set.reps ?? 0);
  }
  return { day, setCount: sets.length, topSet, e1rmKg: e1rm, e1rmSet, volumeKg: volume, bestValue };
}

function recordsOf(sessions: readonly Session[]): Records {
  let top = { set: sessions[0]!.topSet, day: sessions[0]!.day };
  let bestE1rm: Records["bestE1rm"] = null;
  let bestVolume: Records["bestVolume"] = null;
  for (const session of sessions) {
    // On a tie the earlier day keeps the record, it was set first
    if (compareSets(session.topSet, top.set) > 0) top = { set: session.topSet, day: session.day };
    if (session.volumeKg !== null && (bestVolume === null || session.volumeKg > bestVolume.kg)) {
      bestVolume = { kg: session.volumeKg, day: session.day };
    }
    if (session.e1rmKg !== null && session.e1rmSet !== null && (bestE1rm === null || session.e1rmKg > bestE1rm.kg)) {
      bestE1rm = { kg: session.e1rmKg, set: session.e1rmSet, day: session.day };
    }
  }
  return { topSet: top, bestE1rm, bestVolume };
}

function variantKey(set: Pick<HistorySet, "measure" | "loadRule" | "perSide">): string {
  return `${set.measure}:${set.loadRule}:${set.perSide ? "side" : "both"}`;
}

/**
 * Groups the sets of one exercise by how they are read (measure, load rule, per side), then by day. Different
 * variants are never merged: 20 kg per dumbbell and 40 kg combined are not the same number. The variant with the
 * most sets comes first. Sets with no value and no load carry nothing to chart and are left out.
 */
export function buildHistory(sets: readonly HistorySet[]): Variant[] {
  const groups = new Map<string, HistorySet[]>();
  for (const set of sets) {
    if (set.reps === null && set.loadKg === null) continue;
    const key = variantKey(set);
    groups.set(key, [...(groups.get(key) ?? []), set]);
  }
  const variants: Variant[] = [];
  for (const [key, group] of groups) {
    const byDay = new Map<string, HistorySet[]>();
    for (const set of group) byDay.set(set.day, [...(byDay.get(set.day) ?? []), set]);
    const sessions = [...byDay.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([day, daySets]) => {
        const ordered = [...daySets].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.setNumber - b.setNumber);
        return summarize(day, ordered);
      });
    const first = group[0]!;
    variants.push({
      key,
      measure: first.measure,
      loadRule: first.loadRule,
      perSide: first.perSide,
      setCount: group.length,
      sets: [...group].sort((a, b) => a.day.localeCompare(b.day) || a.createdAt.localeCompare(b.createdAt) || a.setNumber - b.setNumber),
      sessions,
      records: recordsOf(sessions),
    });
  }
  return variants.sort((a, b) => b.setCount - a.setCount || a.key.localeCompare(b.key));
}

/** A load for a screen or a chart: in the unit of the person, one decimal. */
export function loadInUnit(kg: number, unit: WeightUnit): number {
  return Number(fromKg(kg, unit).toFixed(1));
}

/** A load as the screens show it, one path for tables and charts: what was typed in this unit, else converted and rounded. */
export function setLoadInUnit(set: Pick<HistorySet, "loadKg" | "enteredValue" | "enteredUnit">, unit: WeightUnit): number {
  if (set.loadKg === null) return 0;
  const entered = set.enteredValue !== null && set.enteredUnit !== null ? { value: set.enteredValue, unit: set.enteredUnit } : undefined;
  return displayWeight(set.loadKg, unit, entered);
}

export type SeriesId = "e1rm" | "topLoad" | "volume" | "bestValue";

export type Series = {
  id: SeriesId;
  /** Weights are in the unit of the person, `bestValue` counts the measure of the variant */
  points: ChartPoint[];
};

/**
 * What can be charted for a variant, oldest day first. Repetitions with a load give the estimated 1RM (when it
 * applies), the heaviest set and the volume. Time and distance give the best value per day, and so do repetitions
 * with no load at all.
 */
export function chartSeries(variant: Variant, unit: WeightUnit): Series[] {
  const series: Series[] = [];
  const weighted = variant.measure === "reps" && variant.sessions.some((session) => session.topSet.loadKg !== null && session.topSet.loadKg > 0);
  if (weighted) {
    const e1rm = variant.sessions.flatMap((s) => (s.e1rmKg === null ? [] : [{ day: s.day, value: loadInUnit(s.e1rmKg, unit) }]));
    if (e1rm.length > 0) series.push({ id: "e1rm", points: e1rm });
    // The same number the tables show for the set: the value typed in this unit, or the load rounded for the plates
    const top = variant.sessions.flatMap((s) => (s.topSet.loadKg === null ? [] : [{ day: s.day, value: setLoadInUnit(s.topSet, unit) }]));
    series.push({ id: "topLoad", points: top });
    const volume = variant.sessions.flatMap((s) => (s.volumeKg === null ? [] : [{ day: s.day, value: loadInUnit(s.volumeKg, unit) }]));
    if (volume.length > 0) series.push({ id: "volume", points: volume });
  } else {
    series.push({ id: "bestValue", points: variant.sessions.map((s) => ({ day: s.day, value: s.bestValue })) });
  }
  return series;
}
