import type { GroupKind } from "@gym/shared";
import type { Translate } from "@/lib/prescription";

// The words of a group of exercises done back to back (issue 146, ADR 0022): "Superset A, 3 rounds, rest 90 s". The name (superset,
// triset, circuit) comes from the number of lines and is never stored. A rest of null is not said (the plan gave none) and a rest of 0
// is said as "no rest". `t` is the translator of the `Groups` namespace.

export type GroupHeading = { label: string; name: GroupKind; rounds: number; restSeconds: number | null };

/** The rest after each round, or null when the plan gave none */
export function restText(t: Translate, restSeconds: number | null): string | null {
  if (restSeconds === null) return null;
  return restSeconds === 0 ? t("noRest") : t("rest", { seconds: restSeconds });
}

/** The line above a group: its name and letter, the rounds and the rest between them. Commas, as the screens say it */
export function groupHeading(t: Translate, group: GroupHeading): string {
  return [`${t(`kind.${group.name}`)} ${group.label}`, t("rounds", { count: group.rounds }), restText(t, group.restSeconds)].filter((part): part is string => part !== null).join(", ");
}

/** What the person does after each round, as a sentence under it. Empty when the plan gave no rest */
export function restAfterText(t: Translate, restSeconds: number | null): string | null {
  if (restSeconds === null) return null;
  return restSeconds === 0 ? t("noRestAfter") : t("restAfter", { seconds: restSeconds });
}
