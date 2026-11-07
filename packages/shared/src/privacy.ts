import { z } from "zod";

// Privacy notice of the pilot (issue 104, ADR 0012). Every fact that is still unknown is ONE constant here, rendered by
// the page from a message parameter, so replacing a marker is a one line change. src/privacy.test.ts fails in CI when
// PRIVACY_NOTICE_FINAL=1 is set and a marker is still in place: set it on the day the notice goes to the real people.

/**
 * Version of the notice, a date (YYYY-MM-DD) that changes whenever the text changes in a way that matters. It is stored
 * in profiles.privacy_notice_version at sign up. The database checks that it is a real date that is not in the future.
 */
export const PRIVACY_NOTICE_VERSION = "2026-11-07";

/** Last update of the text, shown on the page. Equal to the version while the notice is edited in one go. */
export const PRIVACY_NOTICE_UPDATED = "2026-11-07";

/**
 * Facts of the notice. A value in square brackets is a visible marker for a fact nobody has given yet, never invent one.
 * The contact is the personal address of the person in charge of the pilot until the project has its own one (issue 45).
 */
export const PRIVACY_CONTACT = "privacidad@tu-dominio.com";
export const PRIVACY_CONTROLLER = "Lavishmxgames, persona física, responsable del piloto de Gym Platform";
export const PRIVACY_EMAIL_PROVIDER = "Supabase (correo de autenticación integrado)";

/** The values the page puts into the messages. */
export const PRIVACY_FACTS = {
  contact: PRIVACY_CONTACT,
  controller: PRIVACY_CONTROLLER,
  emailProvider: PRIVACY_EMAIL_PROVIDER,
} as const;

/** True for a value that is still a marker in square brackets or an example address on the placeholder domain. */
export const isPrivacyMarker = (value: string): boolean => /^\[[^\]]+\]$/.test(value.trim()) || /@tu-dominio\.com$/i.test(value.trim());

/** Name of the checkbox of the sign up form and the value a browser sends for a ticked one. */
export const PRIVACY_CONSENT_FIELD = "privacy_consent";

/** The checkbox is ticked: a browser sends "on" for a box without a value, nothing at all for an empty one. */
export const privacyConsentSchema = z.literal("on");

/** Keys of the user metadata that the sign up trigger reads (migration 0023). */
export const PRIVACY_METADATA = { consent: "privacy_consent", version: "privacy_notice_version" } as const;

/** Member states of the European Union, ISO 3166 alpha 2, as sent in the header x-vercel-ip-country. */
export const EU_COUNTRIES: readonly string[] = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE",
  "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
];

export type PrivacySection = "mx" | "eu";

/**
 * Which section goes first. The RGPD first only for a member state of the Union, Mexico first for Mexico and for
 * everything else, including a missing header. Both sections are always shown, this only orders them.
 */
export function privacySectionOrder(country: string | null | undefined): [PrivacySection, PrivacySection] {
  const code = typeof country === "string" ? country.trim().toUpperCase() : "";
  return EU_COUNTRIES.includes(code) ? ["eu", "mx"] : ["mx", "eu"];
}
