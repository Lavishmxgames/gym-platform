import type { getTranslations } from "next-intl/server";

// The demo video of the public home page, see the addendum of 2026-12-27 to ADR 0014 (issue 204). The native element and nothing
// else: no script, no library, no autoplay and no loop. `preload="none"` so only the poster downloads until a person presses play.
// The native controls give pause, a time bar, full screen and the captions menu, all reachable by keyboard (WCAG 2.2.2).
// The files live in public/videos/home, on our own origin, so the CSP needs no change: media falls back to default-src 'self'
type Translate = Awaited<ReturnType<typeof getTranslations<"Home">>>;

const base = "/videos/home";

export function DemoVideo({ t, className }: { t: Translate; className: string }) {
  const file = t("demo.file");
  return (
    <section aria-labelledby="demo-title" className={className}>
      <div className="mx-auto w-full max-w-[19rem] rounded-[2.5rem] bg-ink p-2.5 shadow-2xl">
        {/* The box has the ratio of the recording, so the layout shift stays at 0 with or without the poster */}
        <video
          controls
          playsInline
          preload="none"
          width={390}
          height={844}
          poster={`${base}/${file}-poster.webp`}
          aria-label={t("demo.videoLabel")}
          className="block aspect-[390/844] w-full rounded-[2rem] bg-ink"
        >
          <source src={`${base}/${file}.webm`} type="video/webm" />
          <source src={`${base}/${file}.mp4`} type="video/mp4" />
          <track kind="captions" src={`${base}/${file}.vtt`} srcLang={t("demo.lang")} label={t("demo.captionsLabel")} />
          {t("demo.fallback")}
        </video>
      </div>
      <div className="flex flex-col gap-5">
        <h2 id="demo-title" className="font-display text-[clamp(1.75rem,3.5vw,2.5rem)] font-bold leading-[1.1] tracking-[-0.02em] [text-wrap:balance]">
          {t("demo.title")}
        </h2>
        <p className="max-w-[34rem] text-base leading-relaxed">{t("demo.text")}</p>
        <details className="max-w-[34rem] text-base leading-relaxed">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-royal underline">{t("demo.transcriptSummary")}</summary>
          <p className="pt-2">{t("demo.transcript")}</p>
        </details>
      </div>
    </section>
  );
}
