import type { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";

// The tile mosaic and the questions of the public home page, see the addendum of 2026-12-27 to ADR 0014 (issue 218).
// The fragments are drawings with invented data, each marked as an example (data-example), not the real components and they read nothing.
// Plain markup, the tokens of the app and no `style=` attribute (ADR 0008). The questions use the native `details`, no script
type Translate = Awaited<ReturnType<typeof getTranslations<"Home">>>;

const PHOTO = "gym-plates-box";
const WIDTHS = [480, 960, 1440] as const;
const QUESTIONS = ["who", "data", "professional"] as const;
const exercises = ["squat", "bench"] as const;
const tile = "flex min-w-0 flex-col gap-3 rounded-[28px] p-6 sm:p-7";
const tileTitle = "font-display text-2xl font-medium tracking-[-0.01em]";

export function Mosaic({ t, className }: { t: Translate; className: string }) {
  return (
    <section aria-labelledby="mosaic-title" className={className}>
      <h2 id="mosaic-title" className="font-display text-[clamp(2.125rem,5vw,4rem)] font-light leading-[1.05] tracking-[-0.02em] [text-wrap:balance]">
        {t("mosaic.title")}
      </h2>
      <div className="grid gap-4 md:grid-cols-6">
        <article className="on-dark relative isolate flex min-h-[22rem] items-end overflow-hidden rounded-[28px] bg-navy text-surface md:col-span-4 md:min-h-[28rem]">
          <img
            src={`/images/home/${PHOTO}-1440.webp`}
            srcSet={WIDTHS.map((width) => `/images/home/${PHOTO}-${width}.webp ${width}w`).join(", ")}
            sizes="(min-width: 768px) 66vw, 100vw"
            width={960}
            height={1440}
            loading="lazy"
            decoding="async"
            alt={t("photos.alt.platesBox")}
            className="absolute inset-0 -z-20 size-full object-cover"
          />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-t from-navy/95 from-35% via-navy/80 via-65% to-navy/30" />
          <div className="flex flex-col gap-2 p-6 pt-24 sm:p-8">
            <h3 className={tileTitle}>{t("mosaic.photo.title")}</h3>
            <p className="max-w-[28rem] text-base leading-relaxed text-stone">{t("mosaic.photo.text")}</p>
          </div>
        </article>

        <Card level="primary" as="article" className="md:col-span-2">
          <h3 className={tileTitle}>{t("mosaic.today.title")}</h3>
          <p className="text-base leading-relaxed text-stone">{t("mosaic.today.text")}</p>
          <ul data-example="true" role="img" aria-label={t("mosaic.today.label")} className="flex flex-col rounded-2xl bg-surface px-4 py-1 text-ink">
            {exercises.map((key) => (
              <li key={key} className="flex items-center justify-between gap-3 border-b border-gray/20 py-3 last:border-b-0">
                <span className="text-sm">{t(`phone.exercises.${key}.name`)}</span>
                <span className="font-display text-base font-bold tabular-nums">{t(`phone.exercises.${key}.sets`)}</span>
              </li>
            ))}
          </ul>
        </Card>

        <article className={`${tile} border border-gray/25 bg-surface text-ink md:col-span-2`}>
          <h3 className={tileTitle}>{t("mosaic.progress.title")}</h3>
          <p className="text-base leading-relaxed text-gray">{t("mosaic.progress.text")}</p>
          <svg data-example="true" role="img" aria-label={t("mosaic.progress.label")} viewBox="0 0 200 90" className="mt-auto block h-24 w-full">
            <polyline points="5,76 50,64 95,50 140,36 195,14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="text-royal" />
          </svg>
        </article>

        <article className={`${tile} bg-tint text-ink md:col-span-2`}>
          <h3 className={tileTitle}>{t("mosaic.checkin.title")}</h3>
          <p className="text-base leading-relaxed">{t("mosaic.checkin.text")}</p>
          <div data-example="true" role="img" aria-label={t("mosaic.checkin.label")} className="mt-auto flex items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3 text-sm">
            <span className="font-semibold">{t("phone.checkin")}</span>
            <span className="text-gray">{t("phone.checkinHint")}</span>
          </div>
        </article>

        <article className={`${tile} border-2 border-dashed border-royal text-gray md:col-span-2`}>
          <StatusBadge status="soon">{t("status.soon")}</StatusBadge>
          <h3 className={tileTitle}>{t("mosaic.soon.title")}</h3>
          <p className="text-base leading-relaxed">{t("mosaic.soon.text")}</p>
        </article>
      </div>
    </section>
  );
}

export function Faq({ t, className }: { t: Translate; className: string }) {
  return (
    <section aria-labelledby="faq-title" className="on-dark bg-navy text-surface">
      <div className={className}>
        <h2 id="faq-title" className="font-display text-[clamp(2.125rem,5vw,4rem)] font-light leading-[1.05] tracking-[-0.02em] [text-wrap:balance]">
          {t("faq.title")}
        </h2>
        <div>
          {QUESTIONS.map((key) => (
            <details key={key} className="group border-t border-tint/30 last:border-b">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 font-display text-xl font-medium [&::-webkit-details-marker]:hidden">
                {t(`faq.${key}.q`)}
                <span aria-hidden="true" className="shrink-0 font-light text-2xl leading-none group-open:hidden">+</span>
                <span aria-hidden="true" className="hidden shrink-0 font-light text-2xl leading-none group-open:inline">−</span>
              </summary>
              <p className="max-w-[40rem] pb-5 text-base leading-relaxed text-stone">{t(`faq.${key}.a`)}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
