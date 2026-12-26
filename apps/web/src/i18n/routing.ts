import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["es", "en"],
  defaultLocale: "es",
  // The locale cookie holds only "es" or "en", never a token. It is site wide, lax and Secure in production. next-intl cannot set HttpOnly
  localeCookie: { sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production" },
});

export type Locale = (typeof routing.locales)[number];
