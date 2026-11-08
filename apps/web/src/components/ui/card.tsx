import type { ElementType, ReactNode } from "react";

export type CardTone = "surface" | "navy" | "royal" | "dashed";

const base = "card-lift flex flex-col gap-3 rounded-3xl p-6 sm:p-7";

// Text colours of each tone, all documented in the contrast table of ADR 0014
const tones: Record<CardTone, string> = {
  surface: "bg-surface text-gray",
  navy: "bg-navy text-stone",
  royal: "bg-royal text-surface",
  dashed: "border-2 border-dashed border-royal text-gray",
};

/** A rounded block. Pass `as` for the right element, an `article` by default */
export function Card({ tone = "surface", as: Tag = "article", className = "", children }: { tone?: CardTone; as?: ElementType; className?: string; children: ReactNode }) {
  return <Tag className={`${base} ${tones[tone]} ${className}`}>{children}</Tag>;
}
