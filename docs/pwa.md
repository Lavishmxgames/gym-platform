# Installable app (PWA)

## Resumen

* La web se puede instalar en el telefono o el ordenador con un manifiesto, iconos y metadatos de color
* No hay service worker y no se guarda nada de salud en el dispositivo fuera de la sesion normal del navegador
* Los iconos son cuadrados de un solo color, temporales hasta los issues #84 (sistema de diseno) y #86 (identidad)
* Si la persona no tiene sesion, la app instalada abre el login, porque `/es/app` redirige

## What is in place

* Manifest at `/manifest.webmanifest` for the default language (es) from `apps/web/src/app/manifest.ts`, and one per language at `/es/manifest.webmanifest` and `/en/manifest.webmanifest`, linked from the locale layout. All come from `buildManifest` in `apps/web/src/lib/pwa.ts`
* Checked on a real build: `/en/login` and `/es/login` each have exactly one `<link rel="manifest">`, pointing to `/en/manifest.webmanifest` and `/es/manifest.webmanifest`. The explicit metadata of the locale layout replaces the one Next.js would add from `app/manifest.ts`, so there is no duplicate. The root `/manifest.webmanifest` still answers for anyone who asks for it directly
* Name and description are localized from the `Metadata` messages. `display` is `standalone`, `start_url` is `/{locale}/app`, `scope` is `/`
* `THEME_COLOR` and `BACKGROUND_COLOR` live in `apps/web/src/lib/pwa.ts`. The design system changes them there, and runs `node scripts/generate-pwa-icons.mjs` after changing `THEME_COLOR`. A test checks that the icons and the script use the same colour
* Icons in `apps/web/public/icons`: 192, 512 and a maskable 512, written by `scripts/generate-pwa-icons.mjs` with Node and zlib, no dependency, no third party image, no artwork. They are placeholders
* `viewport` with `device-width` and a `theme-color` meta, zoom is not blocked. `icons` metadata links the 192 icon as favicon and as apple touch icon
* The proxy matcher skips only the known public files: `/manifest.webmanifest`, `/{es|en}/manifest.webmanifest`, `/icons/*.png`, `/favicon.ico` and `/robots.txt`, so they are served without a session, without a locale redirect and without a cookie. Any other path with a dot, like `/es/app/log/x.y`, goes through the proxy and answers 404 from its page, see docs/security.md. A new file in `public/` must be added to the matcher in `apps/web/src/proxy.ts` and to its test. Tests pin this for the manifests, the icons and dotted private paths
* Cache: the manifest per language and the icons keep their public headers (`public, max-age=3600` and `public, max-age=0`, checked on a built server). `no-store` from `next.config.mjs` is only for `/{es|en}/app/**`
* CSP is unchanged. `manifest-src` and `img-src` fall back to `'self'`, the manifest and icons are same origin. The security headers of `next.config.mjs` still apply to them

## No service worker, on purpose

* A service worker is not added. Health data must never be stored for offline use, and a worker that caches is the easy way to do it by mistake
* Installability criteria checked from the documented Chrome rules: a manifest with name, icons of 192 and 512, `start_url` and a `display` of standalone or similar, served over HTTPS. Chrome stopped requiring a service worker with a fetch handler to offer install, so none is needed. I could not open the Chrome documentation or run Chrome from this environment, so this comes from the rules as I know them, a person must confirm it in DevTools, Application, Manifest, section Installability
* Safari on iOS adds a site to the home screen without a service worker
* If a future requirement needs a worker, it must be a decision in an ADR, and it must never cache pages, API responses or anything behind a session

## What is stored on the device, and what is not

Stored, none of it health data:

* The manifest and the icons, in the normal HTTP cache of the browser, public files with no personal data
* Static scripts and styles of the app, in the normal HTTP cache, as for any website
* The session cookies, `httpOnly`, `sameSite=lax`, set by the proxy as before, and the `NEXT_LOCALE` cookie with the language. They are not new
* The installed app itself, a shortcut with the name and icon

Not stored:

* No service worker, no Cache Storage, no IndexedDB, no `localStorage`, no `sessionStorage` (a search of `apps/web/src` finds none)
* Pages and answers behind a session keep `Cache-Control: private, no-cache, no-store`. Verified on a built server for `/es/login`, the proxy and Supabase helpers set it on authenticated responses. Nothing here changes it
* Workouts, sets, check-ins, maxes, weights and profile data are only in the page that is open, as before
* Offline: the browser shows its own offline page. The app does not work without a connection, by design

## Checks a person must do

* DevTools, Application, Manifest: no warnings, icons load, installability passes in Chrome on Android and desktop
* Install on Android Chrome and on iOS Safari, open it, sign in, close it, open it again and confirm the session behaves like the browser
* Confirm the Application tab shows no service worker and empty Cache Storage after using the app
* Sign out in the installed app and confirm nothing from the session is left visible on reopening
* Replace the placeholder icons and colours when issues #84 and #86 are done
