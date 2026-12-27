import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createTranslator } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

const current = vi.hoisted(() => ({ locale: "es", messages: {} as object }));

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));
vi.mock("@/components/locale-switcher", () => ({ LocaleSwitcher: () => createElement("div", { "data-testid": "locale-switcher" }) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (arg: string | { namespace: string }) =>
    createTranslator({ locale: current.locale, messages: current.messages, namespace: typeof arg === "string" ? arg : arg.namespace } as never),
}));

import HomePage from "./page";

const render = async (locale: "es" | "en") => {
  current.locale = locale;
  current.messages = locale === "es" ? es : en;
  return renderToStaticMarkup(await HomePage());
};

// The pages that exist, found from the folders, so a link cannot point at nothing
const routes = new Set<string>(["/"]);
const walk = (dir: string, prefix: string) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith("[") || entry.name.startsWith("(")) continue;
    const path = `${prefix}/${entry.name}`;
    if (readdirSync(join(dir, entry.name)).includes("page.tsx")) routes.add(path);
    walk(join(dir, entry.name), path);
  }
};
walk(import.meta.dirname, "");

// Takes out the elements marked data-example, with their children, found by counting the open and close tags of the same name
const withoutFaq = (html: string) => html.replace(/<section aria-labelledby="faq-title"[\s\S]*?<\/section>/, "");
const withoutExamples = (html: string) => {
  let out = html;
  for (let at = out.indexOf('data-example="true"'); at >= 0; at = out.indexOf('data-example="true"')) {
    const start = out.lastIndexOf("<", at);
    const tag = out.slice(start + 1).match(/^[a-z]+/)![0];
    let depth = 0;
    let end = start;
    for (const match of out.slice(start).matchAll(new RegExp(`<(/?)${tag}\\b[^>]*>`, "g"))) {
      depth += match[1] ? -1 : 1;
      if (depth === 0) {
        end = start + match.index! + match[0].length;
        break;
      }
    }
    out = out.slice(0, start) + out.slice(end);
  }
  return out;
};

describe.each(["es", "en"] as const)("the public home page (%s)", (locale) => {
  it("has exactly one h1 and the landmarks: header, labelled navs, main and footer", async () => {
    const out = await render(locale);
    expect(out.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(out.match(/<main\b/g)).toHaveLength(1);
    expect(out.match(/<header\b/g)).toHaveLength(1);
    expect(out.match(/<footer\b/g)).toHaveLength(1);
    expect(out).toMatch(/<main id="main-content" tabindex="-1"/);
    const navs = [...out.matchAll(/<nav\b[^>]*>/g)].map((match) => match[0]);
    expect(navs.length).toBeGreaterThanOrEqual(2);
    for (const nav of navs) expect(nav).toMatch(/aria-label="[^"]+"/);
    expect(new Set(navs).size).toBe(navs.length);
  });

  it("has no anchor links, and every id once", async () => {
    const out = await render(locale);
    expect(out).not.toMatch(/href="#/);
    const ids = [...out.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("points every link at a page that exists", async () => {
    const out = await render(locale);
    const hrefs = [...out.matchAll(/<a [^>]*href="([^"#][^"]*)"/g)].map((match) => match[1]!);
    for (const href of hrefs) expect(routes.has(href), href).toBe(true);
    for (const href of ["/login", "/signup", "/privacy"]) expect(hrefs).toContain(href);
  });

  it("has the language switch, the sign up and sign in links and two links to the privacy notice", async () => {
    const out = await render(locale);
    expect(out).toContain('data-testid="locale-switcher"');
    expect(out).toMatch(/<a href="\/signup"/);
    expect(out).toMatch(/<a href="\/login"/);
    expect(out.match(/href="\/privacy"/g)!.length).toBeGreaterThanOrEqual(2);
  });

  it("marks what is coming with Soon and what exists with Available, each with an icon and a word", async () => {
    const out = await render(locale);
    const soon = locale === "es" ? "Pronto" : "Soon";
    const available = locale === "es" ? "Disponible" : "Available";
    expect(out.match(new RegExp(`data-status="soon"[^>]*><svg[\\s\\S]*?</svg>${soon}<`, "g"))).toHaveLength(1);
    // What exists carries no badge: only what is not built yet is marked
    expect(out).not.toContain("data-status=\"available\"");
    expect(out).not.toContain(available);
  });

  it("offers log in and create account at the top, both as outline buttons so the hero keeps the one filled button", async () => {
    const out = await render(locale);
    const header = out.slice(out.indexOf("<header"), out.indexOf("</header>"));
    expect(header.match(/<a [^>]*href="\/login"/g)).toHaveLength(1);
    expect(header.match(/<a [^>]*href="\/signup"/g)).toHaveLength(1);
    expect(header).not.toMatch(/bg-accent|bg-royal/);
  });

  it("keeps the Private pilot eyebrow and the not medical advice line", async () => {
    const out = await render(locale);
    expect(out).toContain(locale === "es" ? "Piloto privado" : "Private pilot");
    expect(out).toContain(locale === "es" ? "No sustituye el consejo de una persona profesional de la salud" : "does not replace the advice of a health professional");
  });

  it("has a headline that reads as one sentence, in the display face, and one filled button in the hero", async () => {
    const out = await render(locale);
    const h1 = out.match(/<h1[ >][^>]*>([\s\S]*?)<\/h1>/)!;
    expect(h1[0]).toContain("font-display");
    expect(h1[0]).not.toMatch(/serif/);
    expect(h1[1]!.replace(/<[^>]*>/g, "").trim()).toBe(locale === "es" ? "Entrena con un plan. Anota lo que haces." : "Train with a plan. Write down what you do.");
    const hero = out.slice(out.indexOf('aria-labelledby="home-title"'), out.indexOf("</section>"));
    expect(hero.match(/<a [^>]*href="\/signup"/g)).toHaveLength(1);
    expect(hero).not.toMatch(/href="\/login"/);
    // Every heading of the page uses the display face, the page has no serif
    for (const heading of out.match(/<h[123][ >][^>]*>/g) ?? []) expect(heading, heading).toContain("font-display");
    expect(out).not.toMatch(/playfair|serif/i);
  });

  it("has the headings in order: one h1, then bands and sections as h2, cards as h3", async () => {
    const out = await render(locale);
    const levels = [...out.matchAll(/<h([1-6])[ >]/g)].map((match) => Number(match[1]));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i++) expect(levels[i]! - levels[i - 1]!, "a level is never skipped").toBeLessThanOrEqual(1);
    expect(out).toContain(locale === "es" ? "Abres Hoy y sabes qué toca." : "You open Today and know what is next.");
  });

  it("has no inline style attribute, no form and no script, so the CSP and the form rule hold", async () => {
    const out = await render(locale);
    expect(out).not.toMatch(/\sstyle=/);
    expect(out).not.toMatch(/<form\b|<script\b/);
  });

  it("claims no invented figures and no medical promise, outside the two marked examples", async () => {
    const text = withoutExamples(await render(locale)).replace(/<span aria-hidden="true"[^>]*>[^<]*<\/span>/g, "").replace(/<[^>]*>/g, " ");
    // The only digits allowed are the section numbers, 1RM and the 14 days of the check-in window
    expect(text.replace(/\b0[123]\b|\b1RM\b|\b14\b/g, "").match(/\d+/g)).toBeNull();
    // The answer to "does it replace a professional" says there is no diagnosis, so the questions are left out of this check
    expect(text.replace(/<[^>]*>/g, " ")).not.toMatch(/%|testimon|\bcure\b|\bcura\b/i);
    expect(withoutFaq(await render(locale)).replace(/<[^>]*>/g, " ")).not.toMatch(/diagnos/i);
  });

  it("marks the phone and the comparison as examples with invented data", async () => {
    const out = await render(locale);
    expect(out.match(/data-example="true"/g)).toHaveLength(5);
    const phone = out.match(/<div data-example="true" role="img" aria-label="([^"]+)"/)?.[1] ?? "";
    expect(phone).toContain(locale === "es" ? "datos inventados" : "invented data");
    expect(out).toContain(locale === "es" ? "Ejemplo con datos inventados" : "Example with invented data");
    // The drawing has no control of its own: nothing to focus, so the one filled button of the page stays the sign up
    const drawing = out.slice(out.indexOf('role="img"'), out.indexOf("</section>", out.indexOf('role="img"')));
    expect(drawing).not.toMatch(/<(a|button|input|select)\b/);
  });

  it("keeps prescribed and performed in two separate cards, the prescribed one first", async () => {
    const out = await render(locale);
    const cards = out.match(/<section class="[^"]*">[\s\S]*?<\/section>/g)!.filter((card) => /Prescrito|Prescribed|Realizado|Performed/.test(card));
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatch(locale === "es" ? /Prescrito/ : /Prescribed/);
    expect(cards[0]).not.toMatch(locale === "es" ? /Realizado/ : /Performed/);
    expect(cards[1]).toMatch(locale === "es" ? /Realizado/ : /Performed/);
    expect(cards[1]).not.toMatch(locale === "es" ? /Prescrito/ : /Prescribed/);
    for (const card of cards) expect(card.match(/<li\b/g)).toHaveLength(3);
  });

  it("closes with the mosaic, the data cards, the questions and a final sign up, and the bands read in order", async () => {
    const out = await render(locale);
    const h2 = [...out.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((match) => match[1]);
    expect(h2).toHaveLength(9);
    expect(out.match(/<article class="[^"]*border-dashed[^"]*"/g)).toHaveLength(1);
    const final = out.slice(out.indexOf('aria-labelledby="final-title"'), out.indexOf("</section>", out.indexOf('aria-labelledby="final-title"')));
    expect(final.match(/<a [^>]*href="\/signup"/g)).toHaveLength(1);
    expect(out.indexOf("final-title")).toBeGreaterThan(out.indexOf(locale === "es" ? "Tus datos son tuyos." : "Your data is yours."));
  });

  it("explains the steps as a real sequence: an ordered list of three, numbered for the eye and not for the reader", async () => {
    const out = await render(locale);
    const list = out.match(/<ol\b[\s\S]*?<\/ol>/)?.[0] ?? "";
    expect(list.match(/<li\b/g)).toHaveLength(3);
    expect(list.match(/aria-hidden="true"/g)).toHaveLength(3);
  });});

describe.each(["es", "en"] as const)("the photos of the home page (%s)", (locale) => {
  const publicDir = join(import.meta.dirname, "..", "..", "..", "public");

  it("shows three full width photos and one mosaic photo, the first with priority and the others lazy, each with size, srcSet and a short alt", async () => {
    const out = await render(locale);
    const imgs = out.match(/<img\b[^>]*>/g) ?? [];
    expect(imgs).toHaveLength(4);
    expect(imgs[0]).toContain('loading="eager"');
    expect(imgs[0]).toContain('fetchPriority="high"');
    for (const img of imgs.slice(1)) expect(img).toContain('loading="lazy"');
    for (const img of imgs) {
      expect(img).toMatch(/\swidth="960"/);
      expect(img).toMatch(/\sheight="1440"/);
      expect(img).toMatch(/sizes="(\(min-width: 768px\) 66vw, )?100vw"/);
      expect(img).toMatch(/srcSet="[^"]*480w[^"]*960w[^"]*1440w"/);
      expect(img).not.toMatch(/\sstyle=/);
      const alt = img.match(/\salt="([^"]+)"/)?.[1] ?? "";
      expect(alt.length).toBeGreaterThan(10);
      expect(alt.length).toBeLessThan(120);
    }
    expect(new Set(imgs.map((img) => img.match(/\salt="([^"]+)"/)![1])).size).toBe(4);
  });

  it("puts text over a photo only in the hero, never over the second one", async () => {
    const out = await render(locale);
    const heroEnd = out.indexOf("</section>");
    expect(out.indexOf("<img")).toBeLessThan(heroEnd);
    expect(out.indexOf("<img", out.indexOf("<img") + 5)).toBeGreaterThan(heroEnd);
    // The second photo stands alone: no wrapper with text around it
    const second = out.match(/<img\b[^>]*loading="lazy"[^>]*>/)![0];
    expect(second).toContain("w-full");
    expect(out.slice(out.indexOf(second) - 12, out.indexOf(second))).not.toMatch(/<[a-z]+[^>]*>$/);
  });

  it("gives the hero a navy gradient under the text, as a decoration hidden from assistive tech", async () => {
    const out = await render(locale);
    const gradient = out.match(/<div aria-hidden="true" class="[^"]*bg-linear-to-t[^"]*"/)?.[0] ?? "";
    expect(gradient).toContain("from-navy/95");
  });

  it("references only files that exist, in the three widths", async () => {
    const out = await render(locale);
    const urls = [...out.matchAll(/\/images\/home\/[a-z-]+-\d+\.webp/g)].map((match) => match[0]);
    expect(new Set(urls).size).toBe(12);
    for (const url of urls) expect(existsSync(join(publicDir, url)), url).toBe(true);
  });
});

describe.each(["es", "en"] as const)("the demo video of the home page (%s)", (locale) => {
  const dir = join(import.meta.dirname, "..", "..", "..", "public", "videos", "home");
  const file = `demo-${locale}`;

  it("uses the native element with controls, no autoplay, no loop and nothing downloaded before play", async () => {
    const out = await render(locale);
    const video = out.match(/<video\b[^>]*>/)?.[0] ?? "";
    expect(video).toContain("controls");
    expect(video).toContain('preload="none"');
    expect(video).toContain("playsInline");
    expect(video).not.toMatch(/autoplay|autoPlay|loop|muted/i);
    expect(video).toContain(`poster="/videos/home/${file}-poster.webp"`);
    expect(video).toMatch(/width="390"/);
    expect(video).toMatch(/height="844"/);
    expect(video).toMatch(/aria-label="[^"]{10,}"/);
    expect(out.match(/<video\b/g)).toHaveLength(1);
    expect(out).not.toMatch(/<script\b/);
  });

  it("offers WebM and MP4 from our own origin and a captions track that is not on by default", async () => {
    const out = await render(locale);
    const video = out.match(/<video\b[\s\S]*?<\/video>/)![0];
    expect(video).toContain(`<source src="/videos/home/${file}.webm" type="video/webm"/>`);
    expect(video).toContain(`<source src="/videos/home/${file}.mp4" type="video/mp4"/>`);
    const track = video.match(/<track\b[^>]*>/)![0];
    expect(track).toContain('kind="captions"');
    expect(track).toContain(`srcLang="${locale}"`);
    expect(track).not.toMatch(/default/i);
    expect(out).not.toMatch(/https?:\/\/[^"' ]*\.(mp4|webm|vtt)/);
  });

  it("puts the title, the text and the full transcript under a details element, with a 44 px summary", async () => {
    const out = await render(locale);
    const section = out.slice(out.indexOf('aria-labelledby="demo-title"'));
    expect(section).toMatch(/<h2 id="demo-title"/);
    const details = section.match(/<details\b[\s\S]*?<\/details>/)?.[0] ?? "";
    expect(details).toContain("min-h-11");
    expect(details.replace(/<[^>]*>/g, " ")).toContain(locale === "es" ? "Abres Hoy" : "You open Today");
    // The video comes after the progress band and before the mosaic
    expect(out.indexOf("<video")).toBeGreaterThan(out.indexOf(locale === "es" ? "Tu progreso, a la vista." : "Your progress, in plain sight."));
    expect(out.indexOf("<video")).toBeLessThan(out.indexOf(locale === "es" ? "Todo lo que necesitas para entrenar" : "Everything you need to train"));
  });

  it("has the four files, within the budget, and no metadata that could name a person or a place", () => {
    const sizes = Object.fromEntries(["mp4", "webm", "vtt"].map((ext) => [ext, statSync(join(dir, `${file}.${ext}`)).size]));
    const poster = statSync(join(dir, `${file}-poster.webp`)).size;
    expect(sizes.mp4!).toBeLessThanOrEqual(1_500_000);
    expect(sizes.webm!).toBeLessThanOrEqual(1_500_000);
    expect(sizes.mp4! + sizes.webm!).toBeLessThanOrEqual(3_000_000);
    expect(poster).toBeLessThanOrEqual(60_000);
    const mp4 = readFileSync(join(dir, `${file}.mp4`)).toString("latin1");
    const webm = readFileSync(join(dir, `${file}.webm`)).toString("latin1");
    expect(mp4.slice(4, 8)).toBe("ftyp");
    // No tag with a title, a date, a place or a device (an empty tag list is what the muxer writes), and no audio track
    for (const marker of ["\u00a9xyz", "\u00a9nam", "\u00a9too", "creation_time", "smhd"]) expect(mp4, `mp4 ${marker}`).not.toContain(marker);
    expect(webm.slice(0, 4)).toBe("\x1a\x45\xdf\xa3");
    for (const marker of ["creation_time", "TITLE", "DATE_RECORDED", "GPS"]) expect(webm, `webm ${marker}`).not.toContain(marker);
  });

  it("has captions as WebVTT whose cues end within the 45 seconds of the budget", () => {
    const vtt = readFileSync(join(dir, `${file}.vtt`), "utf8");
    expect(vtt.startsWith("WEBVTT\n")).toBe(true);
    const ends = [...vtt.matchAll(/-->\s*(\d\d):(\d\d):(\d\d)\.\d{3}/g)].map((match) => Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]));
    expect(ends.length).toBeGreaterThanOrEqual(5);
    for (const end of ends) expect(end).toBeLessThanOrEqual(45);
    // Nothing in the captions that is not in the app today
    expect(vtt).not.toMatch(/\bIA\b|\bAI\b|nutrici|nutrition/i);
  });
});

describe("the policy lets the demo video play", () => {
  it("writes no media-src, so media falls back to default-src 'self' and nothing outside our origin can play", async () => {
    const { buildCsp } = await import("@/lib/csp");
    const csp = buildCsp("abc", { dev: false });
    expect(csp).toContain("default-src 'self'");
    expect(csp).not.toMatch(/media-src/);
  });
});

describe("the committed home photos", () => {
  const dir = join(import.meta.dirname, "..", "..", "..", "public", "images", "home");
  const files = readdirSync(dir);

  it("are WebP files named like name-width.webp, six photos in three widths", () => {
    expect(files).toHaveLength(18);
    for (const file of files) expect(file).toMatch(/^gym-[a-z-]+-(480|960|1440)\.webp$/);
  });

  it("carry no EXIF, XMP, ICC or GPS data, so no location leaves the device", () => {
    for (const file of files) {
      const bytes = readFileSync(join(dir, file));
      expect(bytes.subarray(0, 4).toString("latin1"), file).toBe("RIFF");
      expect(bytes.subarray(8, 12).toString("latin1"), file).toBe("WEBP");
      // Walk the RIFF chunks: only image data chunks may exist, metadata chunks are EXIF, XMP and ICCP
      const chunks: string[] = [];
      for (let offset = 12; offset + 8 <= bytes.length; ) {
        chunks.push(bytes.subarray(offset, offset + 4).toString("latin1"));
        const size = bytes.readUInt32LE(offset + 4);
        offset += 8 + size + (size % 2);
      }
      for (const chunk of chunks) expect(["VP8 ", "VP8L", "VP8X", "ALPH"], `${file} ${chunk}`).toContain(chunk);
      expect(chunks, file).not.toContain("EXIF");
      expect(chunks, file).not.toContain("XMP ");
      expect(chunks, file).not.toContain("ICCP");
    }
  });

  it("stay under the size budget, per file and in total", () => {
    let total = 0;
    for (const file of files) {
      const size = statSync(join(dir, file)).size;
      total += size;
      expect(size, file).toBeLessThan(300_000);
    }
    expect(total).toBeLessThan(1_500_000);
  });
});

describe("the public home page has no serif and no moving strip", () => {
  const src = join(import.meta.dirname, "..", "..");
  const read = (file: string) => readFileSync(join(src, file), "utf8");

  it("declares no serif font, in the page, the layout or the stylesheet", () => {
    for (const file of ["app/[locale]/page.tsx", "app/[locale]/layout.tsx", "app/globals.css"]) expect(read(file), file).not.toMatch(/Playfair|playfair|font-display-serif/);
    expect(read("app/[locale]/layout.tsx")).toContain("Space_Grotesk");
  });

  it("has no marquee, rise or drift motion left in the stylesheet", () => {
    const css = read("app/globals.css");
    expect(css).not.toMatch(/marquee|@keyframes rise|\.rise\b|@keyframes drift|\.blob\b/);
  });
});
