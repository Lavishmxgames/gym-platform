import type { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui/card";

// Two drawings for the public home page, see the addendum of 2026-12-27 to ADR 0014 (issue 203). Both use invented data and are
// marked as examples: they are not the real components and read nothing of any person. Plain markup and the tokens of the app,
// no `style=` attribute (ADR 0008). The wrappers carry data-example so a test can tell example figures from claims
type Translate = Awaited<ReturnType<typeof getTranslations<"Home">>>;

const exercises = ["squat", "bench", "row"] as const;

/** The Today screen in a phone frame. A picture for assistive tech: one label says what it is and that it is an example */
export function PhoneExample({ t }: { t: Translate }) {
  return (
    <div data-example="true" role="img" aria-label={t("phone.label")} className="mx-auto w-full max-w-[19rem] rounded-[2.5rem] bg-ink p-2.5 shadow-2xl">
      <div className="flex min-h-[30rem] flex-col gap-4 rounded-[2rem] bg-stone p-4 text-ink">
        <p className="font-display text-base font-medium">{t("phone.title")}</p>
        <Card level="primary" className="gap-4 p-4 sm:p-4">
          <div className="flex flex-col gap-1">
            <p className="text-sm text-sky">{t("phone.block")}</p>
            <p className="font-display text-3xl font-bold leading-9 tracking-tight">{t("phone.session")}</p>
          </div>
          <ul className="flex flex-col border-t border-tint/30 text-sm">
            {exercises.map((key) => (
              <li key={key} className="flex items-center justify-between gap-3 border-b border-tint/30 py-2.5">
                <span>{t(`phone.exercises.${key}.name`)}</span>
                <span className="font-display text-base font-bold tabular-nums">{t(`phone.exercises.${key}.sets`)}</span>
              </li>
            ))}
          </ul>
          <div className="rounded-full bg-sky py-2.5 text-center text-sm font-semibold text-ink">{t("phone.start")}</div>
        </Card>
        <p className="font-display text-base font-medium">{t("phone.week")}</p>
        <div className="flex flex-col gap-2">
          <div className="h-1.5 rounded-full bg-tint">
            <div className="h-full w-2/5 rounded-full bg-royal" />
          </div>
          <p className="text-sm text-gray">{t("phone.weekSentence")}</p>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-gray/25 bg-surface px-3.5 py-3 text-sm">
          <span className="flex flex-col">
            <span className="font-semibold text-ink">{t("phone.checkin")}</span>
            <span className="text-gray">{t("phone.checkinHint")}</span>
          </span>
          <span className="font-semibold text-royal">{t("phone.checkinDo")}</span>
        </div>
      </div>
    </div>
  );
}

const sides = ["planned", "done"] as const;

/** Prescribed and performed side by side, each in its own card. They never share a card */
export function CompareExample({ t }: { t: Translate }) {
  return (
    <div data-example="true" className="grid gap-5 md:grid-cols-2">
      {sides.map((side) => (
        <Card key={side} level={side === "planned" ? "primary" : "secondary"} as="section" className="gap-5 sm:p-7">
          <div className="flex items-baseline justify-between gap-3">
            <p className={`text-sm font-semibold uppercase tracking-[0.14em] ${side === "planned" ? "text-sky" : "text-royal"}`}>{t(`compare.${side}.label`)}</p>
            <p className={`text-sm ${side === "planned" ? "text-stone" : "text-gray"}`}>{t("compare.example")}</p>
          </div>
          <h3 className="font-display text-2xl font-bold tracking-tight">{t(`compare.${side}.title`)}</h3>
          <ul className="flex flex-col">
            {exercises.map((key) => (
              <li key={key} className={`flex items-baseline justify-between gap-4 border-t py-3.5 ${side === "planned" ? "border-tint/30" : "border-gray/25"}`}>
                <span className="flex flex-col">
                  <span className="text-base">{t(`compare.${side}.rows.${key}.name`)}</span>
                  <span className={`text-sm ${side === "planned" ? "text-stone" : "text-gray"}`}>{t(`compare.${side}.rows.${key}.note`)}</span>
                </span>
                <span className="font-display text-xl font-bold tabular-nums sm:text-2xl">{t(`compare.${side}.rows.${key}.value`)}</span>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}
