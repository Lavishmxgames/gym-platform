import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/[locale]/manifest.webmanifest/route";
import manifestRoute from "@/app/manifest";
import { routing } from "@/i18n/routing";
import { BACKGROUND_COLOR, buildManifest, PWA_ICONS, THEME_COLOR } from "./pwa";

const webRoot = join(import.meta.dirname, "..", "..");
const publicDir = join(webRoot, "public");

/** Reads size and first pixel of an 8 bit RGB PNG, enough to check the placeholder icons without a library */
function readPng(path: string) {
  const data = readFileSync(path);
  expect(data.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  expect([data[24], data[25]]).toEqual([8, 2]);
  const idat: Buffer[] = [];
  for (let offset = 8; offset < data.length; ) {
    const length = data.readUInt32BE(offset);
    if (data.subarray(offset + 4, offset + 8).toString("ascii") === "IDAT") idat.push(data.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
  }
  const raw = inflateSync(Buffer.concat(idat));
  return { width, height, firstPixel: `#${raw.subarray(1, 4).toString("hex")}`, rawLength: raw.length };
}

describe("web app manifest", () => {
  it("is installable: name, standalone display, start url inside the scope, 192 and 512 icons", () => {
    for (const locale of routing.locales) {
      const manifest = buildManifest(locale);
      expect(manifest.name).toBeTruthy();
      expect(manifest.short_name).toBeTruthy();
      expect(manifest.display).toBe("standalone");
      expect(manifest.start_url).toBe(`/${locale}/app`);
      expect(manifest.start_url?.startsWith(manifest.scope ?? "")).toBe(true);
      const sizes = manifest.icons?.map((icon) => icon.sizes);
      expect(sizes).toContain("192x192");
      expect(sizes).toContain("512x512");
      expect(manifest.icons?.some((icon) => icon.purpose === "maskable")).toBe(true);
    }
  });

  it("is localized and the default one starts at the default language", () => {
    expect(buildManifest("es").description).toMatch(/Entrenamiento/);
    expect(buildManifest("en").description).toMatch(/Training/);
    expect(buildManifest("es").lang).toBe("es");
    expect(manifestRoute().start_url).toBe(`/${routing.defaultLocale}/app`);
  });

  it("takes both colours from the one constant", () => {
    for (const locale of routing.locales) {
      expect(buildManifest(locale).theme_color).toBe(THEME_COLOR);
      expect(buildManifest(locale).background_color).toBe(BACKGROUND_COLOR);
    }
  });

  it("holds nothing personal, only public app text and paths", () => {
    const text = JSON.stringify(buildManifest("es"));
    // An email, a token or a link with a query string would be personal, a plain word like "user" is harmless
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+|eyJ[\w-]+\.|[?&]\w+=|sb-[\w-]*auth/i);
  });

  it("is served per language as manifest json that anyone may cache, and 404 for an unknown language", async () => {
    const ok = await GET(new Request("http://localhost/es/manifest.webmanifest"), { params: Promise.resolve({ locale: "en" }) });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/manifest+json");
    expect(ok.headers.get("cache-control")).toBe("public, max-age=3600");
    expect(((await ok.json()) as { lang: string }).lang).toBe("en");
    const missing = await GET(new Request("http://localhost/fr/manifest.webmanifest"), { params: Promise.resolve({ locale: "fr" }) });
    expect(missing.status).toBe(404);
  });
});

describe("placeholder icons", () => {
  it("exist with the size the manifest declares, in the theme colour", () => {
    for (const icon of PWA_ICONS) {
      const path = join(publicDir, icon.src);
      expect(existsSync(path), icon.src).toBe(true);
      const png = readPng(path);
      expect(`${png.width}x${png.height}`).toBe(icon.sizes);
      expect(png.firstPixel).toBe(THEME_COLOR);
    }
  });

  it("are generated with the same colour as the constant", () => {
    const script = readFileSync(join(webRoot, "..", "..", "scripts", "generate-pwa-icons.mjs"), "utf8");
    expect(script).toContain(`const THEME_COLOR = "${THEME_COLOR}"`);
  });
});

describe("offline storage", () => {
  it("ships no service worker and no cache script, health data is never kept on the device", () => {
    const names = readdirSync(publicDir, { recursive: true }).map(String);
    expect(names.filter((name) => /(^|[\\/])(sw|service-worker|workbox)[^\\/]*\.js$/i.test(name))).toEqual([]);
  });

  it("uses no service worker or browser storage anywhere in the web app source or its config", () => {
    const sources = [join(webRoot, "next.config.mjs")];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.(ts|tsx|mjs)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) sources.push(path);
      }
    };
    walk(join(webRoot, "src"));
    const offenders = sources.filter((file) => /serviceWorker|caches\.open|indexedDB|localStorage|sessionStorage/.test(readFileSync(file, "utf8")));
    expect(sources.length).toBeGreaterThan(20);
    expect(offenders).toEqual([]);
  });
});
