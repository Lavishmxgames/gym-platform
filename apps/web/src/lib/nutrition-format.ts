import type { EntryUnit } from "@gym/shared";

/** A number as typed, without trailing zeros and with the decimal mark of the language: 180, 0,5, 236,59. No grouping, so it never reads as two numbers */
export function formatPlain(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 3, useGrouping: false }).format(value);
}

/** A number for an input: a dot, up to two decimals, no trailing zeros. It is what the form sends and what the parser reads */
export function inputText(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "";
  return String(Number(value.toFixed(2)));
}

/** The units whose canonical amount is a volume */
export const VOLUME_UNITS: readonly EntryUnit[] = ["ml", "fl_oz", "cup_liquid"];
