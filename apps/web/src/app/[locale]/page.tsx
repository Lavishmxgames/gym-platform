import { getTranslations } from "next-intl/server";
import { Playfair_Display } from "next/font/google";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";

// The public home page, see ADR 0014. It only claims what exists today: what is not built carries the badge "Soon".
// Styling is Tailwind classes plus the motion classes of globals.css, no `style=` attribute, so the CSP of ADR 0008 holds.

// The display serif is declared here and not in the layout: only this page downloads it, the app screens keep Space
// Grotesk. Self hosted at build time like the other fonts, see ADR 0014. Two loaders so the italic loads one weight only
const playfair = Playfair_Display({ subsets: ["latin"], weight: ["600", "700"], style: "normal", variable: "--font-playfair", display: "swap" });
const playfairItalic = Playfair_Display({ subsets: ["latin"], weight: "500", style: "italic", variable: "--font-playfair-italic", display: "swap" });

const container = "mx-auto w-full max-w-[1160px] px-5 sm:px-8 lg:px-12";
const eyebrow = "text-sm font-semibold uppercase tracking-[0.14em]";
const sectionTitle = "max-w-3xl font-display-serif text-[clamp(2.1rem,5vw,3.75rem)] font-bold leading-[1.05] tracking-[-0.01em]";
const sectionHead = "flex flex-col gap-3 border-t-2 border-ink pt-5";
const cardTitle = "font-display-serif text-2xl font-semibold tracking-[-0.01em]";
const bigCardTitle = "font-display-serif text-3xl font-semibold tracking-[-0.01em]";
const cardText = "text-base leading-relaxed";
const footerLink = "inline-flex min-h-11 items-center text-base text-surface underline hover:text-surface";
const marqueeList = "marquee-list font-display text-[1.375rem] font-semibold";

const MARQUEE_ITEMS = ["routines", "logging", "max", "checkin", "progress", "yourData"] as const;
// The gym photos, see docs/image-credits.md. Every file exists in 480, 960 and 1440 px wide, all 2:3 portrait
const PHOTOS = ["dumbbellFloor", "barbellRack", "pulleys", "platesBox", "machinesTeal", "dumbbellRack"] as const;
const PHOTO_FILES: Record<(typeof PHOTOS)[number], string> = {
  dumbbellFloor: "gym-dumbbell-floor",
  barbellRack: "gym-barbell-rack",
  pulleys: "gym-pulleys-bw",
  platesBox: "gym-plates-box",
  machinesTeal: "gym-machines-teal",
  dumbbellRack: "gym-dumbbell-rack",
};
const PHOTO_WIDTHS = [480, 960, 1440] as const;
const TRAIN_CARDS = ["planned", "done", "max", "progress"] as const;

export default async function HomePage() {
  const t = await getTranslations("Home");
  const available = t("status.available");
  const soon = t("status.soon");
  const marqueeItems = MARQUEE_ITEMS.map((key) => t(`marquee.items.${key}`));

  return (
    <div className={`${playfair.variable} ${playfairItalic.variable}`}>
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
        <section aria-labelledby="home-title" className="on-dark relative overflow-hidden bg-navy text-surface">
          {/* Decoration never sits under text: the sky circle shows from 1280 px, where it is right of the 860 px text column (it ends at 968 px at 1280 and 1048 px at 1440, the circle starts at 1056 and 1216). Under text only royal blue or navy, see ADR 0014 */}
          <div aria-hidden="true" className="blob pointer-events-none absolute -right-28 top-10 size-[460px] rounded-full bg-royal" />
          <div aria-hidden="true" className="blob pointer-events-none absolute right-0 top-80 size-56 rounded-full bg-sky opacity-90 max-xl:hidden" />
          <div className={`${container} relative`}>
            <div className="flex max-w-[860px] flex-col gap-7 pb-16 pt-8 sm:pb-24 sm:pt-16">
              <p className={`rise ${eyebrow} text-stone`}>{t("eyebrow")}</p>
              <h1 id="home-title" className="rise rise-2 font-display-serif text-[clamp(2.75rem,6.6vw,5.25rem)] font-bold leading-[1.04] tracking-[-0.01em]">
                {t("headlineA")}
                <br />
                {t.rich("headlineB", { em: (chunks) => <em className="font-display-serif-italic font-medium italic">{chunks}</em> })}
              </h1>
              <p className="rise rise-3 max-w-[560px] text-lg leading-relaxed text-stone sm:text-xl">{t("lead")}</p>
              <div className="rise rise-4 flex flex-wrap items-center gap-3.5">
                <Button href="/signup" variant="accent" size="lg">
                  {t("signup")}
                </Button>
                <Button href="/login" variant="outline" size="lg">
                  {t("loginLong")}
                </Button>
              </div>
              <nav aria-label={t("anchorsLabel")} className="rise rise-4 flex flex-wrap items-center gap-2.5 pt-3">
                <span className="mr-1.5 text-sm text-stone">{t("goTo")}</span>
                <Button href="#entrena" variant="outline">
                  {t("anchors.train")}
                </Button>
                <Button href="#registra" variant="outline">
                  {t("anchors.log")}
                </Button>
                <Button href="#datos" variant="outline">
                  {t("anchors.data")}
                </Button>
              </nav>
            </div>
          </div>
        </section>

        <section aria-label={t("marquee.label")} className="border-b-2 border-ink bg-sky text-ink">
          <div className={container}>
            {/* The checkbox is a sibling that comes before the viewport, so `~` in globals.css pauses the track without
                JavaScript. The control only shows while the strip moves: with reduced motion there is nothing to pause */}
            <div className="flex flex-wrap items-center gap-x-3 pt-3">
              <input id="pause-motion" type="checkbox" autoComplete="off" className="marquee-toggle marquee-pause h-11 w-11 shrink-0 text-base accent-royal" />
              <label htmlFor="pause-motion" className="marquee-pause min-h-11 items-center text-sm font-semibold">
                {t("marquee.pause")}
              </label>
              <div className="marquee-viewport w-full">
                <div className="marquee-track">
                  <ul className={marqueeList}>
                    {marqueeItems.map((item) => (
                      <li key={item} className="whitespace-nowrap">
                        {item}
                      </li>
                    ))}
                  </ul>
                  <ul aria-hidden="true" className={`${marqueeList} marquee-copy-clone`}>
                    {marqueeItems.map((item) => (
                      <li key={item} className="whitespace-nowrap">
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section aria-label={t("photos.label")} className="bg-surface">
          <div className={`${container} py-10 sm:py-14`}>
            {/* Plain img and not next/image: next/image writes style="color:transparent" and the CSP of ADR 0008 allows no style attribute. The files are already optimized, so srcSet points at them. No text over photos */}
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-6">
              {PHOTOS.map((key) => (
                <li key={key} className="aspect-[2/3] overflow-hidden rounded-3xl bg-ink">
                  <img
                    src={`/images/home/${PHOTO_FILES[key]}-960.webp`}
                    srcSet={PHOTO_WIDTHS.map((width) => `/images/home/${PHOTO_FILES[key]}-${width}.webp ${width}w`).join(", ")}
                    sizes="(min-width: 1024px) 180px, (min-width: 640px) 33vw, 50vw"
                    width={960}
                    height={1440}
                    loading="lazy"
                    decoding="async"
                    alt={t(`photos.alt.${key}`)}
                    className="size-full object-cover"
                  />
                </li>
              ))}
            </ul>
          </div>
        </section>

        <div className={container}>
          <section id="entrena" aria-labelledby="entrena-title" className="reveal flex scroll-mt-6 flex-col gap-8 pb-10 pt-14 sm:pb-16 sm:pt-24">
            <div className={sectionHead}>
              <p className={`${eyebrow} text-royal`}>
                {t("train.number")} {t("train.name")}
              </p>
              <h2 id="entrena-title" className={sectionTitle}>
                {t("train.title")}
              </h2>
              <StatusBadge status="available">{available}</StatusBadge>
            </div>
            <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr))]">
              {TRAIN_CARDS.map((key) => (
                <Card key={key} tone={key === "planned" ? "navy" : "surface"}>
                  <p className={eyebrow}>{t(`train.${key}.label`)}</p>
                  <h3 className={`${bigCardTitle} ${key === "planned" ? "text-surface" : "text-ink"}`}>{t(`train.${key}.title`)}</h3>
                  <p className={cardText}>{t(`train.${key}.text`)}</p>
                </Card>
              ))}
            </div>
          </section>

          <section id="registra" aria-labelledby="registra-title" className="reveal flex scroll-mt-6 flex-col gap-8 py-10 sm:py-16">
            <div className={sectionHead}>
              <p className={`${eyebrow} text-royal`}>
                {t("log.number")} {t("log.name")}
              </p>
              <h2 id="registra-title" className={sectionTitle}>
                {t("log.title")}
              </h2>
            </div>
            <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr))]">
              <Card tone="surface">
                <StatusBadge status="available">{available}</StatusBadge>
                <h3 className={`${cardTitle} text-ink`}>{t("log.checkin.title")}</h3>
                <p className={cardText}>{t("log.checkin.text")}</p>
              </Card>
              <Card tone="surface">
                <StatusBadge status="available">{available}</StatusBadge>
                <h3 className={`${cardTitle} text-ink`}>{t("log.weight.title")}</h3>
                <p className={cardText}>{t("log.weight.text")}</p>
              </Card>
              <Card tone="dashed">
                <StatusBadge status="soon">{soon}</StatusBadge>
                <h3 className={cardTitle}>{t("log.review.title")}</h3>
                <p className={cardText}>{t("log.review.text")}</p>
              </Card>
              <Card tone="dashed">
                <StatusBadge status="soon">{soon}</StatusBadge>
                <h3 className={cardTitle}>{t("log.nutrition.title")}</h3>
                <p className={cardText}>{t("log.nutrition.text")}</p>
              </Card>
            </div>
          </section>

          <section id="datos" aria-labelledby="datos-title" className="reveal flex scroll-mt-6 flex-col gap-8 pb-16 pt-10 sm:pb-24 sm:pt-16">
            <div className={sectionHead}>
              <p className={`${eyebrow} text-royal`}>
                {t("data.number")} {t("data.name")}
              </p>
              <h2 id="datos-title" className={sectionTitle}>
                {t("data.title")}
              </h2>
              <StatusBadge status="available">{available}</StatusBadge>
            </div>
            <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))]">
              <Card tone="royal">
                <h3 className="font-display-serif text-[1.75rem] font-semibold tracking-[-0.01em]">{t("data.export.title")}</h3>
                <p className={cardText}>{t("data.export.text")}</p>
              </Card>
              <Card tone="royal">
                <h3 className="font-display-serif text-[1.75rem] font-semibold tracking-[-0.01em]">{t("data.erase.title")}</h3>
                <p className={cardText}>{t("data.erase.text")}</p>
              </Card>
            </div>
            <Link href="/privacy" className="inline-flex min-h-12 items-center self-start text-base font-semibold text-ink underline">
              {t("data.privacyCta")}
            </Link>
          </section>
        </div>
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
