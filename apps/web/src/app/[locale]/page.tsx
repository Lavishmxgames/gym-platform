import { getTranslations } from "next-intl/server";
import { DemoVideo } from "@/components/home-demo";
import { CompareExample, PhoneExample } from "@/components/home-examples";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";

// The public home page, see ADR 0014 and its addendum of 2026-12-27 (issue 203). It only claims what exists today: what is not built carries the badge "Soon".
// Styling is Tailwind classes only, no `style=` attribute, so the CSP of ADR 0008 holds. The page has no motion of its own.

const container = "mx-auto w-full max-w-[1160px] px-5 sm:px-8 lg:px-12";
const bandTitle = "font-display text-[clamp(2rem,6vw,4.5rem)] font-bold leading-[1.02] tracking-[-0.03em] [text-wrap:balance]";
const cardTitle = "font-display text-2xl font-semibold tracking-[-0.01em]";
const cardText = "text-base leading-relaxed";
const footerLink = "inline-flex min-h-11 items-center text-base text-surface underline hover:text-surface";
// The gym photos, see docs/image-credits.md. Every file exists in 480, 960 and 1440 px wide, all 2:3 portrait
const PHOTO_FILES = { barbellRack: "gym-barbell-rack", dumbbellFloor: "gym-dumbbell-floor", pulleys: "gym-pulleys-bw" } as const;
const PHOTO_WIDTHS = [480, 960, 1440] as const;
const STEPS = ["open", "log", "progress"] as const;
const ITEMS = ["checkin", "max", "weight"] as const;
const SOON = ["review", "nutrition"] as const;
const DATA = ["export", "erase"] as const;

// Plain img and not next/image: next/image writes style="color:transparent" and the CSP of ADR 0008 allows no style attribute.
// The files are already optimized, so srcSet points at them. The box has a fixed height, so the layout shift stays at 0
function Photo({ file, alt, priority = false, className }: { file: string; alt: string; priority?: boolean; className: string }) {
  return (
    <img
      src={`/images/home/${file}-1440.webp`}
      srcSet={PHOTO_WIDTHS.map((width) => `/images/home/${file}-${width}.webp ${width}w`).join(", ")}
      sizes="100vw"
      width={960}
      height={1440}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"}
      decoding="async"
      alt={alt}
      className={className}
    />
  );
}

export default async function HomePage() {
  const t = await getTranslations("Home");
  const soon = t("status.soon");

  return (
    <div>
      <header className="on-dark bg-navy text-surface">
        <div className={container}>
          <nav aria-label={t("mainNav")} className="flex flex-wrap items-center justify-between gap-4 py-6">
            <Link href="/" className="inline-flex min-h-11 items-center font-display text-[1.375rem] font-bold tracking-tight text-surface no-underline hover:text-surface">
              {t("title")}
            </Link>
            <div className="flex flex-wrap items-center gap-3">
              <LocaleSwitcher />
              <Button href="/login" variant="outline">
                {t("login")}
              </Button>
            </div>
          </nav>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        <section aria-labelledby="home-title" className="on-dark relative isolate flex min-h-[34rem] items-end overflow-hidden bg-navy text-surface sm:min-h-[40rem]">
          {/* The one place where text sits over a photo, see the addendum of 2026-12-27: a navy gradient, strongest under the text. Contrast is measured on the real file */}
          <Photo file={PHOTO_FILES.barbellRack} alt={t("photos.alt.barbellRack")} priority className="absolute inset-0 -z-20 size-full object-cover" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-t from-navy/95 from-35% via-navy/80 via-65% to-navy/30" />
          <div className={`${container} pb-12 pt-32 sm:pb-20`}>
            <div className="flex max-w-[820px] flex-col gap-6">
              <h1 id="home-title" className="font-display text-[clamp(2.5rem,7vw,5rem)] font-bold leading-[1.02] tracking-[-0.03em] [text-wrap:balance]">
                {t("headline")}
              </h1>
              <p className="max-w-[34rem] text-lg leading-relaxed text-stone sm:text-xl">{t("lead")}</p>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                <Button href="/signup" variant="accent" size="lg">
                  {t("signup")}
                </Button>
                <p className="text-sm text-stone">{t("eyebrow")}</p>
              </div>
            </div>
          </div>
        </section>

        <div className="on-dark bg-navy text-surface">
          <div className={`${container} py-8 sm:py-10`}>
            <h2 className={bandTitle}>{t("bands.today")}</h2>
          </div>
        </div>
        <section aria-labelledby="steps-title" className="bg-stone">
          <div className={`${container} grid items-center gap-12 py-14 md:grid-cols-2 sm:py-20`}>
            <div className="flex flex-col gap-8">
              <h2 id="steps-title" className="font-display text-[clamp(1.75rem,3.5vw,2.5rem)] font-bold leading-[1.1] tracking-[-0.02em] [text-wrap:balance]">
                {t("steps.title")}
              </h2>
              <ol className="flex flex-col gap-6">
                {STEPS.map((key, index) => (
                  <li key={key} className="flex gap-4">
                    <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-royal font-display text-base font-bold text-surface">
                      {index + 1}
                    </span>
                    <div className="flex flex-col gap-1">
                      <h3 className="font-display text-xl font-semibold tracking-tight">{t(`steps.${key}.title`)}</h3>
                      <p className={cardText}>{t(`steps.${key}.text`)}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <PhoneExample t={t} />
          </div>
        </section>

        <Photo file={PHOTO_FILES.dumbbellFloor} alt={t("photos.alt.dumbbellFloor")} className="block h-[clamp(16rem,42vw,32rem)] w-full object-cover" />


        <div className="on-dark bg-royal text-surface">
          <div className={`${container} py-8 sm:py-10`}>
            <h2 className={bandTitle}>{t("bands.compare")}</h2>
          </div>
        </div>
        <section aria-label={t("compare.label")} className={`${container} flex flex-col gap-4 py-14 sm:py-20`}>
          <CompareExample t={t} />
          <p className="text-sm">{t("compare.caption")}</p>
        </section>

        <Photo file={PHOTO_FILES.pulleys} alt={t("photos.alt.pulleys")} className="block h-[clamp(16rem,42vw,32rem)] w-full object-cover" />
        <div className="on-dark bg-navy text-surface">
          <div className={`${container} py-8 sm:py-10`}>
            <h2 className={bandTitle}>{t("bands.progress")}</h2>
          </div>
        </div>

        <DemoVideo t={t} className={`${container} grid items-center gap-10 pt-14 sm:pt-20 md:grid-cols-2 md:gap-16`} />

        <section aria-label={t("items.label")} className={`${container} flex flex-col gap-8 py-14 sm:py-20`}>
          <ul className="grid gap-5 md:grid-cols-3">
            {ITEMS.map((key) => (
              <Card key={key} level="secondary" as="li">
                <h3 className="font-display text-2xl font-semibold tracking-tight">{t(`items.${key}.title`)}</h3>
                <p className={`${cardText} text-gray`}>{t(`items.${key}.text`)}</p>
              </Card>
            ))}
          </ul>
          <ul className="grid gap-5 md:grid-cols-2">
            {SOON.map((key) => (
              <Card key={key} tone="dashed" as="li">
                <StatusBadge status="soon">{soon}</StatusBadge>
                <h3 className={cardTitle}>{t(`soon.${key}.title`)}</h3>
                <p className={cardText}>{t(`soon.${key}.text`)}</p>
              </Card>
            ))}
          </ul>
        </section>

        <div className="on-dark bg-royal text-surface">
          <div className={`${container} py-8 sm:py-10`}>
            <h2 className={bandTitle}>{t("bands.data")}</h2>
          </div>
        </div>
        <section aria-label={t("data.label")} className={`${container} flex flex-col gap-8 py-14 sm:py-20`}>
          <div className="grid gap-5 md:grid-cols-2">
            {DATA.map((key) => (
              <Card key={key} level="secondary">
                <h3 className="font-display text-2xl font-semibold tracking-tight">{t(`data.${key}.title`)}</h3>
                <p className={`${cardText} text-gray`}>{t(`data.${key}.text`)}</p>
              </Card>
            ))}
          </div>
          <Link href="/privacy" className="inline-flex min-h-12 items-center self-start text-base font-semibold text-ink underline">
            {t("data.privacyCta")}
          </Link>
        </section>

        <section aria-labelledby="final-title" className="on-dark bg-navy text-surface">
          <div className={`${container} flex flex-col items-start gap-6 py-14 sm:py-20`}>
            <h2 id="final-title" className={bandTitle}>
              {t("final.title")}
            </h2>
            <Button href="/signup" variant="accent" size="lg">
              {t("signup")}
            </Button>
          </div>
        </section>
      </main>

      <footer className="on-dark bg-ink text-stone">
        <div className={`${container} flex flex-wrap items-start justify-between gap-6 py-10`}>
          <div className="flex max-w-[460px] flex-col gap-2">
            <span className="font-display text-[1.375rem] font-bold text-surface">{t("title")}</span>
            <p className="text-sm leading-relaxed">
              {t("footer.tagline")} {t("footer.notMedical")}
            </p>
          </div>
          <nav aria-label={t("footerNav")} className="flex flex-wrap gap-x-6 gap-y-2">
            <Link href="/privacy" className={footerLink}>
              {t("privacyLink")}
            </Link>
            <Link href="/login" className={footerLink}>
              {t("login")}
            </Link>
            <Link href="/signup" className={footerLink}>
              {t("signup")}
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
