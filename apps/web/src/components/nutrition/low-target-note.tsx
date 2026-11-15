import type { ReactNode } from "react";
import { LOW_TARGET_NOTE_ENABLED, lowTargetNoteVisible } from "@gym/shared";
import { InfoIcon } from "@/components/ui/icons";
import { panelTintClass } from "@/components/ui/panel";

/**
 * The slot of the note for a very low kcal target (owner decision 7, ADR 0029): a PILOT GATE. The health reviewer decides whether the note is
 * wanted, the threshold and the wording, and none of that is invented here. The slot is built under the targets form and draws NOTHING until
 * the switch in packages/shared is on, a threshold is set, and `children` (the reviewed text) is given. The note, if wanted, only points to
 * professional help: it does not refuse the value or suggest another one.
 */
export function LowTargetNote({ kcal, children, enabled = LOW_TARGET_NOTE_ENABLED, threshold }: { kcal: number | null; children?: ReactNode; enabled?: boolean; threshold?: number | null }) {
  if (children === undefined || children === null) return null;
  if (!lowTargetNoteVisible(kcal, enabled, threshold)) return null;
  return (
    <p role="note" className={`${panelTintClass} flex-row items-start gap-3 text-base`}>
      <InfoIcon className="mt-1 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
