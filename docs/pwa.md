Español: [pwa.es.md](pwa.es.md)

# Installable app (PWA)

The web app has what a browser needs to offer installation on a phone or a computer. It has a manifest and icons.
Installing it is a manual check, see the last section. It has no service worker, on purpose.

## What is in place

* One manifest per language: `/es/manifest.webmanifest` and `/en/manifest.webmanifest`. The route is `apps/web/src/app/[locale]/manifest.webmanifest/route.ts`
* `/manifest.webmanifest` answers for the default language (es). The file is `apps/web/src/app/manifest.ts`
* Both come from `buildManifest` in `apps/web/src/lib/pwa.ts`
* The locale layout links the manifest of its language through `generateMetadata`
* `name`, `short_name` and `description` come from the `Metadata` messages, so they follow the language
* `id` and `start_url` are `/{locale}/app`, `scope` is `/`, `display` is `standalone`, `dir` is `ltr`
* The manifest route answers 404 for an unknown language and sends `cache-control: public, max-age=3600`
* `THEME_COLOR` is `#0a1b4d` (navy) and `BACKGROUND_COLOR` is `#e5e4dc` (stone). Both live in `apps/web/src/lib/pwa.ts`
* The viewport sets `themeColor` from `THEME_COLOR` and never blocks zoom
* `icons` metadata links `/icons/icon-192.png` as the favicon and as the Apple touch icon
* The manifest holds no personal data. `pwa.test.ts` checks that it has no email, token or query string

## Icons

* Three PNG files in `apps/web/public/icons`: `icon-192.png`, `icon-512.png` and `icon-maskable-512.png`
* They are plain squares in `THEME_COLOR`. They have no artwork and no third party image
* `scripts/generate-pwa-icons.mjs` writes them with Node and zlib, without a dependency. Run `node scripts/generate-pwa-icons.mjs` after changing `THEME_COLOR`
* The comments in the code call them placeholders. `pwa.test.ts` checks their size and their colour, and that the script and `pwa.ts` use the same colour

## Public files and the proxy

* The matcher in `apps/web/src/proxy.ts` skips only these public files: `/manifest.webmanifest`, `/{es|en}/manifest.webmanifest`, `/icons/*.png`, `/favicon.ico` and `/robots.txt`
* No `favicon.ico` or `robots.txt` file exists in `apps/web/public` today. The matcher only reserves those paths
* They are served without a session, without a locale redirect and without cookies
* Any other path with a dot, such as `/es/app/log/x.webmanifest`, still goes through the proxy. `proxy.test.ts` pins this
* A new file in `apps/web/public` must be added to the matcher and to its test
* The private area `/{es|en}/app/**` gets `Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate` from `apps/web/next.config.mjs`
* The CSP in `apps/web/src/lib/csp.ts` has no `manifest-src`, so `default-src 'self'` applies. The manifest and the icons are same origin

## No service worker, on purpose

* Health data must not be kept for offline use, and a worker that caches is an easy way to do it by mistake
* `pwa.test.ts` fails when `public` holds a file named `sw`, `service-worker` or `workbox` with a `.js` extension
* The same test fails when the source of `apps/web/src` or `next.config.mjs` uses `serviceWorker`, `caches.open`, `indexedDB`, `localStorage` or `sessionStorage`
* The app has no offline mode, by design: it never keeps pages or data for offline use
* A future worker needs an ADR first. It must never cache pages, API answers or anything behind a session

## What is stored on the device

* Session cookies set with `httpOnly`, `sameSite: lax` and `secure` in production, see `apps/web/src/lib/supabase/cookies.ts`
* The `NEXT_LOCALE` cookie with the language, which the next-intl middleware sets by default
* Normal HTTP cache of public files such as the manifest and the icons
* Pages under `/{es|en}/app/**` are sent with `Cache-Control: private, no-cache, no-store`
* No service worker, no IndexedDB, no `localStorage` and no `sessionStorage`. `pwa.test.ts` scans the source for them

## Checks a person must do

* DevTools, Application, Manifest: no warnings, the icons load and installability passes on Chrome for Android and for desktop
* Install on Android Chrome and on iOS Safari, sign in, close the app and open it again
* Confirm the Application tab shows no service worker and an empty Cache Storage after using the app
* Sign out in the installed app and confirm nothing from the session is visible on reopening

## Related

* [security.md](security.md): security baseline
* [accessibility.md](accessibility.md): the viewport and zoom rules
* [design-tokens.md](design-tokens.md): the palette that `THEME_COLOR` and `BACKGROUND_COLOR` come from
