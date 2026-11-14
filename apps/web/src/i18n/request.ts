import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { routing } from "./routing";

// Kept on requestLocale on purpose (issue 113): next/root-params is not supported in Server Actions nor in Route Handlers,
// and the Server Actions (apps/web/src/app/actions/*) call getLocale() and getTranslations(). Migrate when Next or
// next-intl allow it.
export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
