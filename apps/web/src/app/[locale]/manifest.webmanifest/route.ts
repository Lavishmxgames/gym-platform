import { hasLocale } from "next-intl";
import { routing } from "@/i18n/routing";
import { buildManifest } from "@/lib/pwa";

/**
 * The manifest in the language of the page. The proxy skips this path by an explicit rule in its matcher (apps/web/src/proxy.ts): no session,
 * no locale redirect, no cookies. It is the same public text for everyone, so it may be cached.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return new Response(null, { status: 404 });
  return new Response(JSON.stringify(buildManifest(locale)), {
    headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=3600" },
  });
}
