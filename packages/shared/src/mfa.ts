import { z } from "zod";

import { roleSchema, type Role } from "./roles";

// The second factor (TOTP) of ADR 0041. Required for coach and admin, optional for an athlete. The database is the authority
// (migration 0051, the claim aal of the token), these are the shapes of what the app accepts and the rules of the screens.

/** The authenticator apps show six digits, often written in two groups of three */
export const TOTP_CODE_LENGTH = 6;

/** The code typed by a person: spaces and dashes between the digits are ignored, anything else is refused */
export const totpCodeSchema = z
  .string()
  .max(32)
  .transform((value) => value.replace(/[\s-]/g, ""))
  .pipe(z.string().regex(new RegExp(`^\\d{${TOTP_CODE_LENGTH}}$`)));

/** The id of a factor comes back from the screen. It must be a UUID before it goes anywhere near the auth service */
export const factorIdSchema = z.uuid();

/** The name a person gives to a phone, so two factors can be told apart. Plain text, no control characters */
export const FACTOR_LABEL_MAX = 32;
export const factorLabelSchema = z
  .string()
  .trim()
  .min(1)
  .max(FACTOR_LABEL_MAX)
  // eslint-disable-next-line no-control-regex -- the point is to refuse control characters
  .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), "no control characters");

/** At least two are recommended, so a second phone is a backup. The app allows up to three verified factors per person */
export const RECOMMENDED_FACTORS = 2;
export const MAX_VERIFIED_FACTORS = 3;

/** Coach and admin must have a second factor. An athlete never has to */
export function requiresSecondFactor(role: Role | string | null | undefined): boolean {
  const parsed = roleSchema.safeParse(role);
  return parsed.success && (parsed.data === "coach" || parsed.data === "admin");
}

export const mfaEnrollSchema = z.object({ label: factorLabelSchema.optional() });
export const mfaConfirmSchema = z.object({ factorId: factorIdSchema, code: totpCodeSchema });
export const mfaChallengeSchema = z.object({ factorId: factorIdSchema.optional(), code: totpCodeSchema });
export const mfaRemoveSchema = z.object({ factorId: factorIdSchema });
