import { createTranslator } from "next-intl";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";

const request = vi.hoisted(() => ({ country: null as string | null }));
const current = vi.hoisted(() => ({ locale: "es", messages: {} as object }));

vi.mock("next/headers", () => ({ headers: async () => new Headers(request.country ? { "x-vercel-ip-country": request.country } : {}) }));
vi.mock("@/i18n/navigation", () => ({ Link: "a" }));
vi.mock("@/components/locale-switcher", () => ({ LocaleSwitcher: () => null }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (arg: string | { locale: string; namespace: string }) => {
    const namespace = typeof arg === "string" ? arg : arg.namespace;
    return createTranslator({ locale: current.locale, messages: current.messages, namespace } as never);
  },
}));

import { PRIVACY_CONTACT, PRIVACY_CONTROLLER, PRIVACY_EMAIL_PROVIDER, PRIVACY_NOTICE_UPDATED, PRIVACY_NOTICE_VERSION } from "@gym/shared";
import PrivacyPage from "./page";

const html = async (locale: "es" | "en") => {
  current.locale = locale;
  current.messages = locale === "es" ? es : en;
  return renderToString(await PrivacyPage());
};

const cases = [
  ["es", { botCheck: "una verificación de Cloudflare (Turnstile)", ownUse: "también por su cuenta para mejorar esa verificación", tracking: "registra los clics en los enlaces de los correos que envía", anonymous: "no se vinculan a tu dirección de correo", checkCookies: "nuestro sitio no las lee ni las usa", mx: "México: LFPDPPP", eu: "Unión Europea: RGPD", notLegal: "no es asesoría legal", backups: "no mantiene copias automáticas", pro: "7 días en el plan Pro", local: "cifradas con gpg (AES256)", keep: "cualquier copia de más de unos 150 días", noPeriod: "El borrado se hace a mano", erase: "siguen dentro de las copias que ya existen", restore: "podría reaparecer", opaque: "un identificador opaco", days: "180 días más o menos", onlyUse: "volver a borrar tu cuenta después de una restauración", encrypted: "copia cifrada de ese archivo va al disco sin conexión", admins: "personas administradoras del servicio pueden leerlo", personal: "Sigue siendo un dato personal", defining: "Estamos definiendo", eu7: "Alemania, dentro de la Unión Europea", region: "región de Fráncfort, Alemania", notStated: "no está indicada" }],
  ["en", { botCheck: "a check by Cloudflare (Turnstile)", ownUse: "also on its own account to improve that check", tracking: "records when a link in the emails it sends is clicked", anonymous: "are not linked to your email address", checkCookies: "our site does not read them or use them", mx: "Mexico: LFPDPPP", eu: "European Union: GDPR", notLegal: "not legal advice", backups: "does not keep automatic backups", pro: "7 days on the Pro plan", local: "encrypted with gpg (AES256)", keep: "any copy older than about 150 days", noPeriod: "The deletion is done by hand", erase: "remains in the copies that already exist", restore: "could reappear", opaque: "an opaque identifier", days: "about 180 days", onlyUse: "to erase your account again after a restore", encrypted: "an encrypted copy of that file goes to the offline disk", admins: "administrators of the service can read it", personal: "It is still personal data", defining: "We are defining", eu7: "in Germany, inside the European Union", region: "Frankfurt region, Germany", notStated: "is not stated" }],
] as const;

beforeEach(() => {
  request.country = null;
});

describe("the public privacy notice", () => {
  for (const [locale, text] of cases) {
    it(`shows the version, the markers, the backup line and the human review warning (${locale})`, async () => {
      const page = await html(locale);
      expect(page).toContain(PRIVACY_NOTICE_VERSION);
      expect(page).toContain(PRIVACY_NOTICE_UPDATED);
      // The facts still unknown are visible and come from the constants, not from the messages
      for (const marker of [PRIVACY_CONTACT, PRIVACY_CONTROLLER, PRIVACY_EMAIL_PROVIDER]) expect(page).toContain(marker);
      expect(page).toContain(text.notLegal);
      expect(page).toContain(text.backups);
      expect(page).toContain(text.pro);
      expect(page).toMatch(/<main id="main-content"/);
      expect(page).not.toContain("[PLAZO COPIAS]");
    });

    it(`says what the local encrypted copies are, how long they stay and that an erasure does not reach them (${locale})`, async () => {
      const page = await html(locale);
      const retention = page.slice(page.indexOf('id="retention-title"'), page.indexOf('id="outside-title"'));
      for (const part of [text.local, text.keep, text.noPeriod, text.erase, text.restore]) expect(retention).toContain(part);
    });

    it(`says what the erasure log keeps, why and for how long, and no longer says it is still being defined (${locale})`, async () => {
      const page = await html(locale);
      const retention = page.slice(page.indexOf('id="retention-title"'), page.indexOf('id="outside-title"'));
      // ADR 0042: only an opaque id and the date, only to erase again after a restore, 180 days. Wording pending legal review (issue 21)
      for (const part of [text.opaque, text.days, text.onlyUse, text.encrypted, text.admins, text.personal]) expect(retention).toContain(part);
      // The old claims are gone: only the controller reads the table, and "no fixed period" next to "we aim to keep no copy longer"
      expect(retention).not.toContain(locale === "es" ? "solo puede leer el responsable" : "only the controller can read it");
      expect(retention).not.toContain(text.defining);
    });

    it(`states the real region of the providers and no longer says it is not stated (${locale})`, async () => {
      const page = await html(locale);
      const share = page.slice(page.indexOf('id="share-title"'), page.indexOf('id="cookies-title"'));
      expect(share).toContain(text.region);
      expect(page).toContain(text.eu7);
      expect(page).not.toContain(text.notStated);
    });

    it(`says that the email provider records the clicks on its links (${locale})`, async () => {
      const page = await html(locale);
      // Inside the section about sharing, with the provider named from the constant
      const share = page.slice(page.indexOf('id="share-title"'), page.indexOf('id="cookies-title"'));
      // The provider and the sentence together: the first line of the section names the provider too
      expect(share).toMatch(new RegExp(`\\(${PRIVACY_EMAIL_PROVIDER}\\) (<!-- -->)?${text.tracking}`));
    });

    it(`says that the tracking is anonymous and that the check can store cookies of its own (${locale})`, async () => {
      const page = await html(locale);
      const share = page.slice(page.indexOf('id="share-title"'), page.indexOf('id="cookies-title"'));
      const cookies = page.slice(page.indexOf('id="cookies-title"'), page.indexOf('id="retention-title"'));
      expect(share).toContain(text.anonymous);
      expect(cookies).toContain(text.checkCookies);
    });

    it(`says what the bot check receives and that its provider also uses it on its own account (${locale})`, async () => {
      const page = await html(locale);
      const share = page.slice(page.indexOf('id="share-title"'), page.indexOf('id="cookies-title"'));
      expect(share).toContain(text.botCheck);
      expect(share).toContain(text.ownUse);
    });

    it(`always shows both legal sections, each saying who it applies to (${locale})`, async () => {
      for (const country of [null, "MX", "DE", "US", "ES", "XX"]) {
        request.country = country;
        const page = await html(locale);
        expect(page).toContain(text.mx);
        expect(page).toContain(text.eu);
        expect(page).toMatch(/id="mexico"/);
        expect(page).toMatch(/id="eu"/);
      }
    });

    it(`puts Mexico first by default and for Mexico, the RGPD first for a member state (${locale})`, async () => {
      const first = async (country: string | null) => {
        request.country = country;
        const page = await html(locale);
        return page.indexOf('id="mexico"') < page.indexOf('id="eu"') ? "mx" : "eu";
      };
      expect(await first(null)).toBe("mx");
      expect(await first("MX")).toBe("mx");
      expect(await first("US")).toBe("mx");
      expect(await first("DE")).toBe("eu");
      expect(await first("fr")).toBe("eu");
      expect(await first("ES")).toBe("eu");
    });
  }
});
