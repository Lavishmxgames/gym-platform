import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createTranslator } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

const current = vi.hoisted(() => ({ locale: "es", messages: {} as object }));

vi.mock("next/font/google", () => ({ Playfair_Display: () => ({ variable: "playfair-variable" }) }));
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

describe.each(["es", "en"] as const)("the public home page (%s)", (locale) => {
  it("has exactly one h1 and the landmarks: header, labelled navs, main and footer", async () => {
    const out = await render(locale);
    expect(out.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(out.match(/<main\b/g)).toHaveLength(1);
    expect(out.match(/<header\b/g)).toHaveLength(1);
    expect(out.match(/<footer\b/g)).toHaveLength(1);
    expect(out).toMatch(/<main id="main-content" tabindex="-1"/);
    const navs = [...out.matchAll(/<nav\b[^>]*>/g)].map((match) => match[0]);
    expect(navs.length).toBeGreaterThanOrEqual(3);
    for (const nav of navs) expect(nav).toMatch(/aria-label="[^"]+"/);
    expect(new Set(navs).size).toBe(navs.length);
  });

  it("has an anchor target for every anchor link, and every id once", async () => {
    const out = await render(locale);
    const anchors = [...out.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]!);
    expect([...anchors].sort()).toEqual(["datos", "entrena", "registra"]);
    for (const id of anchors) expect(out.match(new RegExp(`\\sid="${id}"`, "g")), id).toHaveLength(1);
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

  it("has the pause control as a real labelled checkbox before the strip, and the copy hidden from assistive tech", async () => {
    const out = await render(locale);
    const box = out.match(/<input\b[^>]*type="checkbox"[^>]*>/)?.[0] ?? "";
    expect(box).toContain('id="pause-motion"');
    expect(box).toContain("marquee-toggle");
    expect(out).toMatch(/<label for="pause-motion"[^>]*>[^<]+<\/label>/);
    // The checkbox and the viewport are siblings, which the CSS selector `~` needs: no element is opened between them
    const between = out.slice(out.indexOf(box) + box.length, out.indexOf('<div class="marquee-viewport'));
    expect(between).toMatch(/^<label [^>]*>[^<]+<\/label>$/);
    const hidden = out.match(/<ul aria-hidden="true"[^>]*>[\s\S]*?<\/ul>/g) ?? [];
    expect(hidden).toHaveLength(1);
    expect(hidden[0]).toContain("marquee-copy-clone");
    const real = out.match(/<ul class="marquee-list[^"]*">[\s\S]*?<\/ul>/)?.[0] ?? "";
    expect(real.match(/<li\b/g)).toHaveLength(hidden[0]!.match(/<li\b/g)!.length);
  });

  it("marks what is coming with Soon and what exists with Available, each with an icon and a word", async () => {
    const out = await render(locale);
    const soon = locale === "es" ? "Pronto" : "Soon";
    const available = locale === "es" ? "Disponible" : "Available";
    expect(out.match(new RegExp(`data-status="soon"[^>]*><svg[\\s\\S]*?</svg>${soon}<`, "g"))).toHaveLength(2);
    expect(out.match(new RegExp(`data-status="available"[^>]*><svg[\\s\\S]*?</svg>${available}<`, "g"))!.length).toBeGreaterThanOrEqual(4);
  });

  it("keeps the Private pilot eyebrow and the not medical advice line", async () => {
    const out = await render(locale);
    expect(out).toContain(locale === "es" ? "Piloto privado" : "Private pilot");
    expect(out).toContain(locale === "es" ? "No sustituye el consejo de una persona profesional de la salud" : "does not replace the advice of a health professional");
  });

  it("sets the headline in the display serif, with one italic word, and reads as one sentence", async () => {
    const out = await render(locale);
    const h1 = out.match(/<h1[ >][^>]*>([\s\S]*?)<\/h1>/)!;
    expect(h1[0]).toContain("font-display-serif");
    expect(h1[1]).toMatch(/<em class="font-display-serif-italic[^"]*italic[^"]*">(datos|data)<\/em>/);
    expect(h1[1]).not.toContain("font-display ");
    const sentence = h1[1]!.replace(/<br\s*\/?>/g, " ").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    expect(sentence).toBe(locale === "es" ? "Entrena con calma. Registra con datos." : "Train with calm. Log with data.");
    // Every h2 and h3 of the page is serif too, and nothing else is
    for (const heading of out.match(/<h[23][ >][^>]*>/g) ?? []) expect(heading, heading).toContain("font-display-serif");
    expect(out).toContain("playfair-variable");
  });

  it("has no inline style attribute, no form and no script, so the CSP and the form rule hold", async () => {
    const out = await render(locale);
    expect(out).not.toMatch(/\sstyle=/);
    expect(out).not.toMatch(/<form\b|<script\b/);
  });

  it("claims no invented figures and no medical promise", async () => {
    const text = (await render(locale)).replace(/<[^>]*>/g, " ");
    // The only digits allowed are the section numbers, 1RM and the 14 days of the check-in window
    expect(text.replace(/\b0[123]\b|\b1RM\b|\b14\b/g, "").match(/\d+/g)).toBeNull();
    expect(text).not.toMatch(/%|testimon|diagnos|\bcure\b|\bcura\b/i);
  });
});

describe.each(["es", "en"] as const)("the photo band of the home page (%s)", (locale) => {
  const publicDir = join(import.meta.dirname, "..", "..", "..", "public");

  it("sits between the marquee and the train section, with six photos, lazy, with size, srcSet and a short alt", async () => {
    const out = await render(locale);
    const band = out.slice(out.indexOf('aria-label="' + (locale === "es" ? "Fotos del gimnasio" : "Gym photos") + '"'), out.indexOf('id="entrena"'));
    expect(out.indexOf("marquee-viewport")).toBeLessThan(out.indexOf(locale === "es" ? "Fotos del gimnasio" : "Gym photos"));
    const imgs = band.match(/<img\b[^>]*>/g) ?? [];
    expect(imgs).toHaveLength(6);
    for (const img of imgs) {
      expect(img).toMatch(/\swidth="960"/);
      expect(img).toMatch(/\sheight="1440"/);
      expect(img).toContain('loading="lazy"');
      expect(img).toMatch(/sizes="[^"]+"/);
      expect(img).toMatch(/srcSet="[^"]*480w[^"]*960w[^"]*1440w"/);
      expect(img).not.toMatch(/\sstyle=/);
      const alt = img.match(/\salt="([^"]+)"/)?.[1] ?? "";
      expect(alt.length).toBeGreaterThan(10);
      expect(alt.length).toBeLessThan(120);
    }
    expect(new Set(imgs.map((img) => img.match(/\salt="([^"]+)"/)![1])).size).toBe(6);
    // No text over photos: the list items hold only the image
    for (const li of band.match(/<li\b[\s\S]*?<\/li>/g) ?? []) expect(li.replace(/<img\b[^>]*>/, "").replace(/<[^>]*>/g, "").trim()).toBe("");
  });

  it("references only files that exist, in the three widths", async () => {
    const out = await render(locale);
    const urls = [...out.matchAll(/\/images\/home\/[a-z-]+-\d+\.webp/g)].map((match) => match[0]);
    expect(new Set(urls).size).toBe(18);
    for (const url of urls) expect(existsSync(join(publicDir, url)), url).toBe(true);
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

describe("the display serif stays on the public home page", () => {
  const src = join(import.meta.dirname, "..", "..");
  const files: string[] = [];
  const walkSrc = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walkSrc(path);
      else if (/\.(tsx?|css)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) files.push(path);
    }
  };
  walkSrc(src);

  it("is used and declared only by the home page and the stylesheet that defines the utility", () => {
    const users = files.filter((file) => /font-display-serif|Playfair|playfair/.test(readFileSync(file, "utf8"))).map((file) => file.slice(src.length + 1).replaceAll("\\", "/"));
    expect(users.sort()).toEqual(["app/[locale]/page.tsx", "app/globals.css"]);
  });

  it("is not declared in the global layout, so the app screens do not download it", () => {
    const layout = readFileSync(join(import.meta.dirname, "layout.tsx"), "utf8");
    expect(layout).not.toMatch(/Playfair|playfair/);
    expect(layout).toContain("Space_Grotesk");
  });
});
