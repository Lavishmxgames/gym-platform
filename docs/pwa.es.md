English: [pwa.md](pwa.md)

# App instalable (PWA)

La app web tiene lo que un navegador necesita para ofrecer la instalación en un teléfono o en un computador. Tiene un manifiesto e íconos.
Instalarla es una comprobación manual, ver la última sección. No tiene service worker, a propósito.

## Lo que existe

* Un manifiesto por idioma: `/es/manifest.webmanifest` y `/en/manifest.webmanifest`. La ruta es `apps/web/src/app/[locale]/manifest.webmanifest/route.ts`
* `/manifest.webmanifest` responde con el idioma por defecto (es). El archivo es `apps/web/src/app/manifest.ts`
* Ambos salen de `buildManifest` en `apps/web/src/lib/pwa.ts`
* El diseño del idioma enlaza el manifiesto de su idioma mediante `generateMetadata`
* `name`, `short_name` y `description` salen de los mensajes `Metadata`, así que siguen el idioma
* `id` y `start_url` son `/{locale}/app`, `scope` es `/`, `display` es `standalone` y `dir` es `ltr`
* La ruta del manifiesto responde 404 para un idioma desconocido y envía `cache-control: public, max-age=3600`
* `THEME_COLOR` es `#0a1b4d` (navy) y `BACKGROUND_COLOR` es `#e5e4dc` (stone). Ambos viven en `apps/web/src/lib/pwa.ts`
* El viewport define `themeColor` con `THEME_COLOR` y nunca bloquea el zoom
* Los metadatos `icons` enlazan `/icons/icon-192.png` como favicon y como ícono táctil de Apple
* El manifiesto no tiene datos personales. `pwa.test.ts` comprueba que no tenga correo, token ni cadena de consulta

## Íconos

* Tres archivos PNG en `apps/web/public/icons`: `icon-192.png`, `icon-512.png` e `icon-maskable-512.png`
* Son cuadrados lisos del color `THEME_COLOR`. No tienen arte ni imágenes de terceros
* `scripts/generate-pwa-icons.mjs` los escribe con Node y zlib, sin dependencias. Ejecuta `node scripts/generate-pwa-icons.mjs` después de cambiar `THEME_COLOR`
* Los comentarios del código los llaman provisionales. `pwa.test.ts` comprueba su tamaño y su color, y que el script y `pwa.ts` usen el mismo color

## Archivos públicos y el proxy

* El matcher de `apps/web/src/proxy.ts` omite solo estos archivos públicos: `/manifest.webmanifest`, `/{es|en}/manifest.webmanifest`, `/icons/*.png`, `/favicon.ico` y `/robots.txt`
* Hoy no existe un archivo `favicon.ico` ni `robots.txt` en `apps/web/public`. El matcher solo reserva esas rutas
* Se sirven sin sesión, sin redirección de idioma y sin cookies
* Cualquier otra ruta con un punto, como `/es/app/log/x.webmanifest`, sigue pasando por el proxy. `proxy.test.ts` lo fija
* Un archivo nuevo en `apps/web/public` debe agregarse al matcher y a su prueba
* El área privada `/{es|en}/app/**` recibe `Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate` desde `apps/web/next.config.mjs`
* La CSP de `apps/web/src/lib/csp.ts` no tiene `manifest-src`, así que se aplica `default-src 'self'`. El manifiesto y los íconos son del mismo origen

## Sin service worker, a propósito

* Los datos de salud no deben guardarse para uso sin conexión, y un worker que guarda en caché es una forma fácil de hacerlo por error
* `pwa.test.ts` falla cuando `public` contiene un archivo llamado `sw`, `service-worker` o `workbox` con extensión `.js`
* La misma prueba falla cuando el código de `apps/web/src` o `next.config.mjs` usa `serviceWorker`, `caches.open`, `indexedDB`, `localStorage` o `sessionStorage`
* La app no tiene modo sin conexión, por diseño: nunca guarda páginas ni datos para uso sin conexión
* Un worker futuro necesita un ADR antes. Nunca debe guardar en caché páginas, respuestas de la API ni nada que esté detrás de una sesión

## Qué se guarda en el dispositivo

* Cookies de sesión con `httpOnly`, `sameSite: lax` y `secure` en producción, ver `apps/web/src/lib/supabase/cookies.ts`
* La cookie `NEXT_LOCALE` con el idioma, que el middleware de next-intl define por defecto
* Caché HTTP normal de archivos públicos como el manifiesto y los íconos
* Las páginas bajo `/{es|en}/app/**` se envían con `Cache-Control: private, no-cache, no-store`
* Sin service worker, sin IndexedDB, sin `localStorage` y sin `sessionStorage`. `pwa.test.ts` busca esos usos en el código

## Comprobaciones que debe hacer una persona

* DevTools, Application, Manifest: sin advertencias, los íconos cargan y la instalación pasa en Chrome para Android y para escritorio
* Instalar en Chrome de Android y en Safari de iOS, iniciar sesión, cerrar la app y abrirla de nuevo
* Confirmar que la pestaña Application no muestra service worker y que Cache Storage está vacío tras usar la app
* Cerrar sesión en la app instalada y confirmar que al reabrirla no se ve nada de la sesión

## Relacionado

* [security.es.md](security.es.md): base de seguridad
* [accessibility.es.md](accessibility.es.md): reglas del viewport y del zoom
* [design-tokens.es.md](design-tokens.es.md): la paleta de la que salen `THEME_COLOR` y `BACKGROUND_COLOR`
