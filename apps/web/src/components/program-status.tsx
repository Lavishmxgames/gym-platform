import { StatusChip, type ChipState, type ChipTone } from "@/components/ui/status-chip";

export type ProgramStatusValue = "draft" | "active" | "finished";

// A program state is a chip of the page anatomy: a pencil in a dashed outline for a draft, a play arrow in the strongest fill
// for the one in use, a check for a finished one. Each has its own shape and icon, so it is never told by colour alone
const states: Record<ProgramStatusValue, ChipState> = { draft: "draft", active: "active", finished: "done" };

/** The state of a program with an icon and a word. The word comes from the caller so it goes through i18n. */
export function ProgramStatus({ status, tone = "light", children }: { status: ProgramStatusValue; tone?: ChipTone; children: string }) {
  return <StatusChip state={states[status]} tone={tone}>{children}</StatusChip>;
}
