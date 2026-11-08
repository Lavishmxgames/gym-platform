import type { ElementType, ReactNode } from "react";

// The calm card of the private screens: a rounded block from the tokens with no hover lift and no motion (ADR 0014).
// The class strings are exported whole so a `form` can be a card by itself, without a wrapper.
// Ink on surface 16.88 to 1, ink on tint 14 to 1, gray on both is the support text.
export const panelClass = "flex flex-col gap-5 rounded-3xl border border-gray/25 bg-surface p-4 text-ink sm:p-7";
/** A tinted card for notes the person should notice without alarm */
export const panelTintClass = "flex flex-col gap-3 rounded-3xl bg-tint p-4 text-ink sm:p-7";

/** The title of a card: Space Grotesk comes from the base style of h2 */
export const panelTitleClass = "text-xl font-bold tracking-tight text-ink";

export type PanelTone = "surface" | "tint";

/** A card for a block of a private screen. Pass `as` for the right element, a `section` by default */
export function Panel({ tone = "surface", as: Tag = "section", className = "", children, ...rest }: { tone?: PanelTone; as?: ElementType; className?: string; children: ReactNode } & { id?: string; role?: string; "aria-labelledby"?: string }) {
  return (
    <Tag className={`${tone === "tint" ? panelTintClass : panelClass} ${className}`} {...rest}>
      {children}
    </Tag>
  );
}
