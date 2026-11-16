import { z } from "zod";

/** The only value of `?signedout=` that the login page believes. It is set after "Sign out on all devices" (issue 196) */
export const SIGNED_OUT_EVERYWHERE = "all";

/** True only for the exact value, so an address made by hand cannot show anything else */
export function isSignedOutEverywhere(value: unknown): boolean {
  return z.literal(SIGNED_OUT_EVERYWHERE).safeParse(value).success;
}
