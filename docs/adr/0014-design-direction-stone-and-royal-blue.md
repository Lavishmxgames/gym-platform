# ADR 0014: Design direction Stone and royal blue

Español: [0014-design-direction-stone-and-royal-blue.es.md](0014-design-direction-stone-and-royal-blue.es.md)

* Status: accepted on 2026-11-15, the owner reviewed the screens on a real phone and approved them. Screen reader review and a check on more devices stay as ongoing work
* Date: 2026-11-08

## Resumen

* Direccion visual elegida por el dueno: C, "Piedra y azul rey". Neutros calidos como piedra, un azul rey para acciones y enlaces, y un azul marino para la portada y las bandas oscuras
* Los colores viven una sola vez, en el bloque `@theme` de `apps/web/src/app/globals.css`, con nombres semanticos. Un test calcula el contraste de cada par de texto desde esos valores y falla si baja de 4,5 (3 para texto grande)
* Tipografia: Playfair Display (serifa) solo en los titulares h1, h2 y h3 de la pagina de inicio publica. Space Grotesk en los titulares del resto de la web y de toda la app, e Inter para el texto. Todas con `next/font` (alojadas en nuestro servidor al construir, sin llamar a Google). La serifa se declara en la pagina de inicio, asi la app no la descarga
* El movimiento existe solo en la pagina de inicio publica, con CSS, y siempre dentro de `prefers-reduced-motion: no-preference`. Las pantallas de la app se quedan quietas
* Salvia (verdes tranquilos) fue una propuesta y se descarto. Todavia no hay fotografia: la portada deja el espacio previsto sin imagenes de relleno inventadas
* Primer paso del issue 84: base de diseno y pagina de inicio. Las pantallas de la app se redisenan una por una en los pasos siguientes

## Context

* Issue [#84](https://github.com/Lavishmxgames/gimnasio-rutina-alimentacion/issues/84) asks for an own identity and design system. The references shared there are inspiration only, no assets, code or copy were taken from them
* The product holds health data and the pilot users are five close people: the look must feel calm and be readable first, expressive second
* `docs/accessibility.md` left the palette, the type scale and the focus ring colour waiting for this decision
* The CSP (ADR 0008) allows `font-src 'self'` and `style-src` with a nonce only, so no Google Fonts link and no `style=` attribute
* Origin of the colours: the neutrals come from the look of a gym site shared as inspiration, only the idea of a warm stone and gray base was taken. The blue was measured on an image of the Tec logo, `#0033A0`. Only the colour is used, never the mark or the logo

## Options

Direction
* A. Other directions explored by the lead: not chosen
* B. Salvia, a muted green palette on a warm background: proposed and discarded by the owner
* C. Stone and royal blue: warm neutrals, a strong blue, a deep navy for dark bands. Chosen by the owner

Fonts
* A. A Google Fonts `<link>`: blocked by the CSP and sends the IP of each visitor to a third party
* B. `next/font/google`: the font files are downloaded at build time and served from our own origin. Chosen
* C. Font files committed in the repo with `next/font/local`: same result, more files to maintain. Fallback if the build cannot reach Google

Motion
* A. A JavaScript animation library: more code, more weight, needs care with the CSP
* B. CSS only, as progressive enhancement. Chosen

## Decision

### Tokens

Defined once as Tailwind v4 theme variables, so `bg-royal`, `text-ink`, `border-navy` and so on exist, and as CSS variables for plain CSS.

| Token | Value | Role |
| --- | --- | --- |
| `stone` | `#E5E4DC` | page background |
| `surface` | `#F6F5F0` | cards, light text on dark. Derived |
| `ink` | `#141414` | main text, footer. Derived |
| `gray` | `#4A4A47` | support text |
| `royal` | `#0033A0` | actions, links, focus ring, data cards |
| `navy` | `#0A1B4D` | hero and dark bands |
| `sky` | `#8FA9E8` | accent and details. Light: only dark text on it |
| `tint` | `#DCE5F8` | light labels |

Semantic aliases: `primary` (royal), `on-primary` (surface), `accent` (sky), `on-accent` (ink), `muted` (gray), `focus` (royal). Components should ask for a role first and for a colour name when no role fits.

### Contrast table

Computed with the WCAG 2.x formula from the token values, checked by `apps/web/src/design-tokens.test.ts` on every run.

| Text on background | Ratio | Limit | Use |
| --- | --- | --- | --- |
| ink on stone | 14.44 | 4.5 | main text |
| gray on stone | 6.97 | 4.5 | support text |
| royal on stone | 8.31 | 4.5 | links, eyebrows, outline buttons, focus ring |
| surface on royal | 9.71 | 4.5 | primary buttons, data cards |
| surface on navy | 15.07 | 4.5 | hero, dark cards, outline buttons |
| stone on navy | 12.89 | 4.5 | hero lead, eyebrow |
| sky on navy | 7.06 | 4.5 | details on dark |
| ink on sky | 7.90 | 4.5 | badges, accent buttons, marquee strip |
| royal on tint | 8.38 | 4.5 | light labels |
| tint on navy | 13.01 | 4.5 | light labels on dark |
| ink on surface | 16.88 | 4.5 | card titles |
| gray on surface | 8.15 | 4.5 | card text |
| stone on ink | 14.44 | 4.5 | footer text |
| surface on ink | 16.88 | 4.5 | footer links |
| royal on sky | 4.55 | 3, non text | focus ring on the marquee strip |
| sky on royal | 4.55 | 3, decoration only | circle on the hero, never text |

* Never light text on sky: surface on sky is only 2.14
* Rule: no light decorative element (sky) may sit under light text. Under text only royal or navy decoration is allowed (surface on royal 9.71). The sky circle of the hero is `aria-hidden` and hidden below 1280 px (`max-xl:hidden`), where it sits right of the 860 px text column. A test checks the classes of every `bg-sky` decoration
* The test `design-tokens.test.ts` also reads the `bg-*` and `text-*` classes of the home page and the shared components and checks each pair of the same state. It is a plain scan of class strings: it does not see a pair split across nested elements, so a human still reviews decoration under text
* Never rely on colour alone for a state: the badges carry an icon and a word, the Soon badge also changes its outline to dashed
* Links keep their underline: the base style of `a` sets `text-decoration: underline`, because the Tailwind preflight removes it and colour alone fails WCAG 1.4.1. Buttons and pills that are links opt out with `no-underline` (a class beats the base layer)

### Focus ring

* 2 px, offset 2 px, colour `--focus-ring`: royal on light surfaces, surface inside a container with the class `on-dark`
* No outline is removed anywhere, the scan test of `docs/accessibility.md` keeps checking it

### Typography

* Public home page: Playfair Display, a display serif, on `h1`, `h2` and `h3` only. Weights 600 and 700 normal and 500 italic, `latin` subset. The headline has one italic word ("datos", "data"), written as a next-intl rich message (`<em>`) so the sentence stays whole for translators and for screen readers. Headlines use a letter spacing of -0.01em and a line height of 1.04 to 1.05, because the -0.03em of the grotesque spoils a serif
* Rest of the site and the whole app: Space Grotesk (headings, set on `h1` to `h4` in the base layer) and Inter (text), both with the `latin` subset, which covers Spanish and English
* Why a sans inside the app: it shows weights, reps and dates. The figures of a display serif are old style (they change height and width), and they compare worse in a column than the lining figures of Space Grotesk
* Why the serif is declared in `apps/web/src/app/[locale]/page.tsx` and not in the layout: `next/font` only adds a font to the routes that import it, so the app screens do not download it. The page sets the CSS variables `--font-playfair` and `--font-playfair-italic` on its wrapper, and the utilities `font-display-serif` and `font-display-serif-italic` read them. A test fails if the serif appears outside the home page or in the layout
* The logo name and the marquee strip stay in Space Grotesk, the serif is for headlines only
* Alternative left aside for now: Fraunces, a softer variable serif with optical sizes. Playfair Display is closer to the reference and was chosen by the owner. Revisit if Playfair feels too sharp in real use
* Measured in Chrome headless on the local server: the h1 takes 2 lines from 768 px up, 4 lines at 375 px without overflow, the first call to action is visible without scrolling at 800 px of height, no horizontal scroll, and the network only asks localhost. The login page loads Inter and Space Grotesk and no serif
* Loaded in `apps/web/src/app/[locale]/layout.tsx` with `next/font/google`. Next.js downloads the files at build time and serves them from `/_next/static`, so `font-src 'self'` holds and nothing talks to Google at run time. The variables `--font-inter` and `--font-space-grotesk` feed `--font-sans` and `--font-display`
* Sizes: body text 16 px or more in the app, support text 14 px minimum. `text-xs` (12 px) still exists in the older screens and goes away as each screen is restyled

### Motion policy

* Motion lives only on the public home page. App screens, forms and charts stay calm
* All motion is inside `@media (prefers-reduced-motion: no-preference)`: the page is static by default, and a person who asks for less motion gets none
* Only `translate`, `scale` and `opacity` move. No layout properties, no `box-shadow`, no filters
* Scroll driven effects sit inside `@supports ((animation-timeline: view()) and (animation-range: entry))`, with `animation-timeline` written after the `animation` shorthand. Content is visible by default, so a browser without support (Firefox today) shows everything with no effect. No polyfill
* The marquee strip needs a pause control (WCAG 2.2.2): a real checkbox and label, a sibling of the strip so a CSS selector pauses it without JavaScript. The duplicated copy is `aria-hidden` and, like the control, only exists while there is motion. With reduced motion the strip is a static wrapped list
* No more than 3 flashes per second (nothing flashes), no autoplay video
* A test checks these rules in `globals.css`

### Photography

* There is no photography yet. The home page keeps the space planned for it and uses no stock or invented filler images. Real photos will need an `alt` text, and the CSP rule `img-src 'self'` already allows them from our own origin

### CSP

* No `style=` attribute and no inline `<style>`: everything is Tailwind classes or the stylesheet that Next.js serves. ADR 0008 does not change

### Shared components

* `apps/web/src/components/ui`: `Button` (link, anchor or button, 44 px minimum), `StatusBadge` (Available, Soon, icon and word), `Card`. Only what the home page needs

### Existing pages and the installed app

* They inherit the new background, ink text and fonts, and are not restructured in this step
* Two contrast fixes for the stone background: `text-red-700` became `text-red-800` and `text-neutral-500` became `text-neutral-600`
* The installed app uses navy as theme colour and stone as background colour (`apps/web/src/lib/pwa.ts`), and the placeholder icons were generated again with navy

## Consequences

* Easier: one place to change the palette, and a failing test if the change breaks reading
* Easier: the public page has a face, with no new dependency and no script
* Harder: the build needs to reach Google once to fetch the fonts (option C is the fallback)
* Harder: the older screens mix the new palette with neutral and amber classes until they are restyled. Their `bg-neutral-900` buttons and `border-neutral-200` cards are off palette or faint
* Open: the look was written without a person checking it on a real device. It needs a review on a phone and a desktop, and with a screen reader, before the status becomes accepted
* Open: the Tec blue is only a colour here. Using their name or logo would need their permission, and none is used
* Reverse this if the owner changes direction: the tokens are the only place where the palette lives

## Next steps

* Restyle the app screens one by one with the tokens and the shared components: today, check-in, programs, log, progress, maxes, account, settings, login, signup, privacy. Calm, no motion
* Replace `text-xs` with a 14 px minimum, and the chart colours in `apps/web/src/lib/chart-theme.ts`
* Add real photography to the home page
* The exercise animations are issue 48
* The mascot is issue 86

## Step 2a: app shell and dashboard (issue 84)

### Resumen

* Todas las rutas bajo `/[locale]/app/**` comparten un marco: barra lateral azul marino desde 1024 px y barra inferior por debajo. Vive en `app/[locale]/app/layout.tsx` y solo dibuja navegacion, no lee datos ni autoriza. Cada pagina sigue pidiendo la sesion y la base de datos sigue aplicando RLS
* Items: Hoy, Rutinas, Progreso, Check-in, Mi cuenta. Rutinas incluye `/app/programs` y `/app/log`, Progreso incluye `/app/progress` y `/app/maxes`, Mi cuenta incluye `/app/account` y `/app/settings`. Ajustes, idioma y cerrar sesion van en el pie de la barra lateral y en la cabecera en pantallas estrechas
* `/app` es ahora el panel: entrenamiento de hoy (prescrito y realizado en regiones separadas), check-in y recordatorio de peso, maximos, progreso y semana. Todo se lee en el servidor con la sesion de la persona, sin clave de servicio ni funciones nuevas
* Decisiones para el dueno: la app no puede marcar un programa como activo ni fijar `starts_on`. El panel sigue el programa activo y, si no hay, el borrador mas nuevo. Sin fecha de inicio muestra la primera semana y lo dice en pantalla

### Summary

* Shell: `AppShell` (server) plus `AppNav` (client, only to read the path and set `aria-current="page"`). The sidebar and the bottom bar are the same list, the stylesheet hides one, so there is a single navigation for assistive technology. The pages keep their own `main`, the skip link of the locale layout still points at it
* Data: profile, programs with their week numbers, today's check-in, latest weight, logs of the week with their sets, maxes with corrections, then the planned week, the history of the exercise trained last, exercise names and the maxes of today's lines. Every query names the own person. A failed query throws (no empty box for an outage), an empty answer is an empty state with a next step
* Reused: `prescriptionText` (same prescribed load as the program page), `currentMaxes` and `correctionRows`, `maxWeightText` (moved from the maxes page to `lib/maxes-data.ts`), `weightReminderDue` (same rule as the check-in page), `buildHistory` and `chartSeries`, `startPlannedWorkoutAction` for the log button
* Rules of the panel, in `lib/dashboard-data.ts`: a line is done when the sets performed reach the sets prescribed; a day is done when each of its sessions has a finished log in the week; the week of the program comes from `starts_on`, the first week without it, and "ended" past the last week
* Chart: plain SVG on the server, `role="img"` with an `aria-label`, and the same values as a visible list. If the last exercise has no load it draws the best value per session
* Colour pairs added to the contrast test: ink on tint, navy on tint, tint on royal. The scan of class strings now also reads the shell and the dashboard components
* Not checked by eye with a real session: the data driven pages need Supabase. The components were looked at on a temporary preview page (deleted) at 1440, 1024 and 390 px

### Corrections after review

* Un programa con `starts_on` futuro es "por empezar": el panel dice "Empieza el {fecha}" y no muestra el entrenamiento de hoy. El programa empieza el mismo dia de `starts_on`
* Un dia cuenta como hecho si cualquier log con `ended_at` apunta a ese entrenamiento durante la semana, aunque se hiciera otro dia. Si no: Parcial (hay series sin terminar), Sin hacer (dia anterior a hoy), Hoy o Pendiente (dias que vienen). Cada estado lleva palabra e icono distinto
* Las sesiones del mismo dia se ordenan por la posicion de sus secciones en el plan (la tabla `workouts` no tiene posicion propia), nunca por titulo
* Las paginas del area usan `max-w-3xl` (`max-w-4xl` el programa) sin `min-h-screen`, para usar el ancho del panel y no forzar scroll con la cabecera movil. `error.tsx` no cambia: esta fuera del marco

* A program whose `starts_on` is in the future is "upcoming": the dashboard says "Starts on {date}" and shows no workout of today. A program begins on its `starts_on` day
* A day counts as done if any log with `ended_at` points at that workout during the week, even if it was done on another day. Otherwise: Partial (sets without a finished workout), Missed (a day before today), Today or Pending (days to come). Each state has a word and its own icon
* Sessions of the same day are ordered by the position of their sections in the plan (`workouts` has no position of its own), never by title
* Pages of the area use `max-w-3xl` (`max-w-4xl` for the program) with no `min-h-screen`, so they use the panel width and the mobile header causes no extra scroll. `error.tsx` is unchanged: it renders outside the shell

## Step 2b part 1: access screens

* Log in, sign up, forgot password and account deleted share one layout, `apps/web/src/components/access-layout.tsx`. A new access screen must use it and add its headline and line under `Access.<screen>` in both message files
* From 1024 px it is a split screen: a navy panel on the left (name as a link home, eyebrow, headline, one line, privacy notice link) and the form on stone on the right. Below 1024 px the panel becomes a navy band on top with the name, the headline and the line, and the form follows. The eyebrow and the privacy nav of the panel hide below 1024 px, a privacy link sits under the form there
* One h1 per page, the form title. The headline of the panel is a `p` styled as a heading, so the outline keeps a single heading. One `main` named by the h1, one banner, one labelled nav
* The headline uses Space Grotesk, the serif stays on the public home page only. Support text is 16 px, the smallest text is the 14 px eyebrow and password hint
* Decoration is `aria-hidden`. Under light text only royal: the royal circle is behind the text on purpose (surface on royal 9.71, tint on royal is added to the contrast test). The sky circle sits in the top right corner, right of the 460 px headline column, and hides below 1280 px like on the home page. Measured with boxes of the text lines at 1280 and 1440 px: no overlap with sky
* Fields are 52 px tall with a 1.5 px gray border (gray on stone 6.97, on surface 8.15, both above the 3 to 1 of non text contrast), 16 px text and the royal focus ring of the base styles. The submit is the shared `Button`, primary, large and full width
* No motion on these screens. The only transition left is the colour change on hover of the shared Button, which was already there
* Behavior is unchanged: same server actions, validation, status regions, autocomplete values, field names and form posts that work before hydration. The reset password step lives inside the private area (`/app/account?reset=1`) and is restyled with the account screens

## Step 2b part 2: check-in and maxes

### Resumen

* `/app/check-in` y `/app/maxes` usan el nuevo `PageHeader` (eyebrow, un solo h1, intro en gris de 16 px), tarjetas `Panel` y el `Button` compartido. Solo cambia lo visual: acciones, validacion, ids, `aria-describedby`, regiones en vivo y el envio protegido (ADR 0010) quedan igual
* Piezas nuevas en `components/ui`: `Field` (etiqueta con `htmlFor`, ayuda debajo, error con icono y texto), clases `inputClass`, `selectClass` y `textareaClass` (52 px, borde gris de 1,5 px, 16 px), `FormMessage`, `Panel`, `PageHeader` e iconos decorativos
* Dos colores nuevos en los tokens: `danger` (`#991b1b`) y `success` (`#166534`), los mismos rojo 800 y verde 800 que ya se usaban, ahora con nombre y con sus pares en el test de contraste. Un error o un guardado siempre lleva icono y palabras
* Los campos del check-in van en una columna en pantallas estrechas y en dos desde 768 px. Las zonas de molestia van en una columna por debajo de 360 px, en dos hasta 1024 px y en tres desde ahi. Las etiquetas se parten en lineas, nunca se cortan
* "Sin barra (mancuernas o maquina)" no cabia en un select de movil. En los maximos la opcion ahora dice "Sin barra" y la explicacion va como ayuda debajo (`Maxes.noBar`, `Maxes.barHelp`). La pagina de registro sigue con su texto
* Regla: las demas paginas privadas adoptan estas piezas de una en una en los pasos siguientes. No se crean estilos de campo nuevos

### Summary

* Shared pieces: `Field` takes a render prop and gives the control `id`, `aria-describedby` (help, error, extra ids, in that order) and `aria-invalid`. The scan tests treat a control inside a `Field` that spreads `{...control}` as labelled and described, and `ui.test.ts` checks the wiring itself
* `Panel` has no hover lift: private screens stay calm. The safety notice is a tint `Panel` that stays an `aside` with `aria-labelledby` as before, with an info icon and the same fixed text
* Maxes: current maxes are a list with the exercise on the left and the value plus the type as words on the right, each row opens the percent table. Register and estimate are cards. The unit select and the kg or lb conversion are unchanged. The estimate button is the secondary variant, the register button the primary one
* `Button` gained a `danger` variant (confirm removal) and passes `aria-label`, `aria-describedby` and `autoFocus` to a real button
* A native select cannot wrap its text. Very long exercise names can still be cut inside the closed select on a 360 px phone, the open list shows them whole
* Measured in Chrome headless on a temporary preview with fictitious data (deleted) at 375, 768, 1024, 1280 and 1440 px, in es and en: no horizontal scroll, one h1, every field at least 52 px, no text under 14 px, no cut select text, primary buttons royal

## Dashboard key data (issue 132)

### Resumen

* El panel abre con una region "Datos clave" (un h2) y tres teselas: peso mas reciente, ultimo entrenamiento terminado y check-ins de los ultimos 7 dias. Todo se lee en el servidor con la sesion de la persona y con el id propio en cada consulta, sin clave de servicio, funciones ni migraciones
* Regla del peso: se muestra como un dato, no como una nota. Solo el valor y su fecha, en la unidad del perfil y con el mismo redondeo que la pagina de check-in. Sin flechas, sin cambio respecto al peso anterior, sin colores de bueno o malo, sin meta, sin porcentaje y sin comparacion. Si no hay peso: "Anota tu peso" con el enlace, sin numero
* Grafica del peso: una sola linea azul rey (`royal`) con puntos pequenos, dibujada en el servidor como SVG, con los pesos de los ultimos 90 dias en la zona horaria de la persona. Con un solo peso o ninguno no se dibuja. Sin linea de meta, sin area de color, sin ejes con cifras, sin flechas ni diferencia, sin colores de juicio. La unica excepcion es la grafica grande de Progreso, ver "Progress dashboard (issue 134)"
* La escala vertical se centra en el rango de los datos y nunca es mas estrecha que 2 kg o 4 lb, con un margen de una decima arriba y abajo, para que una variacion pequena no parezca grande
* La grafica es accesible: `role="img"` con un `aria-label` (registros, minimo y maximo), el rango escrito como texto visible de 14 px y una tabla de fecha y peso dentro de un `details`. Con mas de 40 registros se dibuja solo la linea. Si un dia tiene mas de un peso se usa uno solo con una regla fija pero arbitraria (el id mas alto, los ids son uuid al azar), la misma en Hoy y en Progreso. `body_metrics` no guarda la hora, asi que no hay un "ultimo recibido"
* Pendiente de decidir (issues 132 y 136): dejar que cada persona oculte el peso, y su grafica, del panel desde sus preferencias. Necesita un ajuste guardado en el perfil y no se implementa aqui. Hasta entonces el peso se muestra siempre en el panel de su propia persona. Decidido en el ADR 0017 (migracion 0028)
* Check-ins: dias distintos con check-in entre hoy y los 6 dias anteriores, en la zona horaria de la persona, como texto "N de 7 dias". Ultimo entrenamiento: fecha y titulo del ultimo registro con `ended_at`, o "Entrenamiento libre" si no seguia un entrenamiento del programa, y un aviso con icono y palabra si hay uno en curso

### Summary

* The dashboard opens with a "Key data" region (one h2) and three tiles: latest weight, last finished workout and check-ins of the last 7 days. All of it is read on the server with the session of the person and the own id in every query, with no service key, no function and no migration
* Weight rule: weight is shown as a data point, not as a grade. Only the value and its date, in the unit of the profile and with the same rounding as the check-in page. No arrows, no change since the previous weight, no colours of good or bad, no goal, no percentage and no comparison. With no weight it says "Log your weight" with the link and shows no number
* Weight chart: a single royal blue line with small dots, drawn on the server as SVG, with the weights of the last 90 days in the time zone of the person. With one weight or none it is not drawn. No goal line, no coloured area, no axis with numbers, no arrows or difference, no colours of judgment. The one exception is the large chart of the Progress tab, see "Progress dashboard (issue 134)"
* The vertical scale is centred on the range of the data and is never narrower than 2 kg or 4 lb, with a tenth of margin above and below, so a small change does not look big
* The chart is accessible: `role="img"` with an `aria-label` (records, lowest and highest), the range written as visible 14 px text and a date and weight table inside a `details`. Past 40 records only the line is drawn. When a day has more than one weight one is used by a fixed but arbitrary rule (the highest id, ids are random uuids), the same on Today and Progress. `body_metrics` has no time of its own, so there is no "last one received"
* Pending decision (issues 132 and 136): let each person hide the weight, and its chart, from the dashboard in their preferences. It needs a stored profile setting and is not implemented here. Until then the weight always shows on the dashboard of its own person. Decided in ADR 0017 (migration 0028)
* Check-ins: different days with a check-in from today back 6 days, in the time zone of the person, as the text "N of 7 days". Last workout: date and title of the latest log with `ended_at`, or "Free workout" when it did not follow a planned session, and a notice with icon and word when one is in progress
* Colour pairs: ink, gray and royal on surface, already in the contrast table. The scan of class strings now also reads `key-data-card.tsx` and `weight-sparkline.tsx`

## Page anatomy and the Today tab (issue 132, tabs redesign, proposal D)

### Resumen

* Todas las pestañas hablan el mismo idioma de página: cabecera, secciones con el título sobre el fondo, una tarjeta principal como máximo y un solo botón relleno por pantalla. Esta entrega crea las piezas compartidas y las estrena en Hoy y en Progreso (solo las secciones nuevas, el resto de Progreso sigue en el issue 134)
* Piezas en `apps/web/src/components/ui`: `Page` (el `main`, ancho de 1040 px y ritmo vertical), `PageHeader` (título, una línea de contexto y una acción opcional), `Section` (título h2 sobre el fondo, ayuda en gris y un enlace), `Card` con tres niveles (`primary` marino, `secondary` superficie con borde fino, `quiet` solo líneas), `StatusChip` (icono, palabra y forma), `TextLink` (enlace subrayado de 44 px) y `BlockError` (estado de error de un bloque)
* Hoy: tarjeta principal con el entrenamiento, que lleva el único botón relleno. Empezar, Continuar cuando hay un registro abierto de esa sesión, o Continuar el entrenamiento abierto cuando el abierto es otro (lo dice con palabras, nunca dos botones de empezar). Después Falta por hacer, la tira de la semana y tres datos clave
* Los máximos y la gráfica del peso salen de Hoy y pasan a Progreso, por decisión del dueño. El peso sigue la preferencia de ocultarlo (ADR 0017): oculto no se consulta ni se dibuja, en ninguna de las dos pestañas
* Cada bloque tiene estado vacío y estado de error propio. Un bloque que falla lo dice con icono y palabras y un enlace para reintentar, el resto de la pantalla sigue funcionando. Solo el perfil detiene la página, porque sin él no se sabe si la persona oculta el peso
* Sin migración, sin dependencias nuevas, sin estilos en línea, sin fuentes externas y sin movimiento

### Summary

#### Anatomy of a page, from top to bottom

1. Header: title (h1), one line of context and, only when the screen creates or starts something, one action. A screen that only reads has none. It is a plain block, not a `header`, so the shell keeps the one banner
2. Optional sub navigation: a segmented control of two or three options, never tabs inside tabs. Not built yet, no screen needs it in this delivery
3. One primary card at most (navy). It holds the main action when the screen is a task
4. Sections: the title (h2) sits on the background, an optional line of help in gray 14 px, an optional link on the right
5. Quiet lists: rows with hairlines on the background, for what is secondary or finished

#### Card levels

| Level | Look | Use |
| --- | --- | --- |
| `primary` | navy, 28 px radius, `on-dark` focus ring, surface text | what is active or due today, one per screen |
| `secondary` | surface, 1 px `gray/25` border, 24 px radius, ink text | normal content: data tiles, empty and error states, forms |
| `quiet` | no fill and no box, a hairline above and a hairline under each row (`quietRowClass`), gray text | lists: to do, maxes, history, finished items |

None of them has a hover lift or a transition. The old `tone` of `Card` stays for the public home page.

#### One filled button per screen

* Royal on light surfaces, sky with ink text on navy (`Button` variants `primary` and `accent`). Everything else is an outline button or an underlined `TextLink`
* It lives in the header (create), in a task panel (start or continue) or at the end of a form (save). Progress reads and has none
* Entrenamiento abierto (issue 202): la pagina puede mostrar el boton de guardar de cada formulario de serie abierto, plegados por defecto. Terminar y Descartar son de contorno. `SetForm` tiene la propiedad `nested`: los formularios dentro de una linea o de un grupo usan el boton de contorno, y solo el de la primera linea actual de un grupo, o el del ejercicio libre cuando no hay ninguna, queda relleno (issue 215)
* Open workout (issue 202): the page may show the save button of each open set form, collapsed by default. Finish and Discard are outlined. `SetForm` has a `nested` prop: forms inside a line or a group use the outlined button, and only the first current line of a group, or the free exercise form when there is none, stays filled (issue 215)
* Today: Start workout, Continue workout, Continue the open workout, or none (finished session, a session that is not a gym session, a failed block). With no program the empty state offers Create a program as the filled one, and with an open workout and nothing to start it is Continue. `todayAction` in `lib/dashboard-data.ts` decides it and is tested without a database

#### States by icon, word and shape

* `StatusChip`: done is filled with a check, pending a dashed outline with a clock, partial a light fill with a half circle, missed a plain outline with a minus, active (a workout in progress) the strongest fill with a play arrow. The week strip adds a plain dash for a day of rest
* Never colour alone, and no red or green of judgment. A missed day is "Not done" in an outline, not an alarm. `danger` is kept for the error state of a block, always with icon and words
* Today gets a royal ring on top of its fill, so it shows even when the day is already done

#### Type scale

Defined once in the `@theme` block of `globals.css` (`--text-*`) and checked by `design-tokens.test.ts`. Space Grotesk for headings and figures, Inter for text, both from `next/font`.

| Role | Size and line | Utility | Font and weight |
| --- | --- | --- | --- |
| Page title | 30/34, 36/40 from 640 px, 40/44 from 1024 px | `text-title sm:text-title-md lg:text-title-lg` | Space Grotesk 700 |
| Highlighted figure | 30/34 | `text-title` | Space Grotesk 700, tabular figures |
| Section title (h2) | 22/28 | `text-section` | Space Grotesk 600 |
| Card title (h3) | 18/24 | `text-card` | Space Grotesk 600 |
| Prescription number | 26/28 | `text-figure` | Space Grotesk 700, tabular figures |
| Row name | 17/22 | `text-row` | Inter 600 |
| Text | 16/24 | `text-base` | Inter 400 |
| Support | 14/20, the minimum of the app | `text-sm` | Inter 400 in gray |
| Overline | 14, uppercase, 0.1em | `text-sm uppercase tracking-[0.1em]` | Inter 600 |

#### Space scale

Tailwind steps of 4 px, only these: 4 (icon and text), 8 (small group), 12 (rows and chips), 16 (padding of rows, gap title to content), 24 (card padding from 640 px, between columns), 32 (between sections on a tablet), 40 (between sections on a desktop), 56 (end of page). On a phone the gap between sections is 28 and a card has 20 of padding. Radii: primary card 28, card 24, week day 16, button and chip pill. Content up to 1040 px (`max-w-260`). Controls are 44 px at least.

#### Today, block by block

* Primary card: eyebrow with the program and the week (`Fuerza base, semana 3`, only the program name when the program has no start date, with the usual note), title of the session, what it holds (`4 bloques, 6 ejercicios y 3 notas libres`), up to three main lines with the prescription as the big number (`3 × 6`) and the load as support text, and "and N more lines" for the rest. The load is the one of the program page: `prescriptionParts` in `lib/prescription.ts` splits what `prescriptionText` joins, so both show the same number
* Which session: with several on the same day the card is about the open one, else the first that is not finished, else the first. The others are told in one line ("Also today") with no button of their own. A finished session shows Done and a link to its log
* Prescribed and performed stay apart: the card shows only the prescription. What was done lives in the log, and the line "You have sets logged in 2 of 6 exercises" counts lines with a completed set without mixing the sets into the card
* The Start button is the existing `startPlannedWorkoutAction` in a form, with its own redirects and its own check for another open workout. Continue is a link to `/app/log/{id}`
* Still to do: the check-in of today (Pending or Done) and the weight reminder only when it is due by `weightReminderDue` and the weight is not hidden
* Week strip: seven days with the weekday letter, the number, an icon and, for assistive technology, the full name, the state word and the titles. A line under the strip tells the same in words
* Key data: latest weight as value and date (link to Progress), last workout, check-ins of the last 7 days. Weight rules of "Dashboard key data" below stay: value and date, no arrows, no deltas, no goals, no colours of judgment. Hidden: two tiles and a line that does not mention the weight, and `body_metrics` is not queried
* The query for the 90 day window, the maxes of the whole person, the history of the last exercise and the sets of the week are gone from Today. It reads fewer rows than before

#### Progress, this delivery only

* A Weight section (value, date, the neutral 90 day chart and the table of values inside a `details`, link to log) and a Maxes section (the three newest and the link to all of them), above the existing list of exercises, which only gets a section title ("Loads per exercise") so the heading order is right. Its own redesign is issue 134
* The weight section is not rendered and its queries are not made when the person hides the weight. A profile that cannot be read as a profile hides it too (fails closed), and says the maxes could not load because their unit is unknown

#### Decisions and open points

* The mini chart of the last exercise trained (the old progress card of Today) stays out of Today and is left for issue 134, which decides where the loads per exercise live. Progress already has a page per exercise
* The per line performed region of the old Today card (Done or Pending for each exercise) is gone on purpose: the approved board shows only the prescription there, and what was performed per exercise lives in the workout log
* Failure rules: a failed block, or a planned week that does not fit its schema, turns that block into an error state and is traced on the server with the block name and the error code only (`lib/block-trace.ts`, no message, payload, id or weight). The weight reminder and the check-in are separate rows, so one failing does not take the other down. A profile that cannot be read fails closed: no weight, and on Today no load either, because the unit is unknown (never a fallback to kilograms). Progress then says in one neutral line that the weight cannot be shown
* The date line under the title uses the full date of the language ("Miércoles, 11 de noviembre de 2026"), the board wrote "Miércoles 11 de noviembre"
* The weight uses the existing `formatWeight`, which writes a decimal point in Spanish too (`78.4 kg`, the board has `78,4 kg`). Decimal formatting by language is a separate change
* The sub navigation, the pending dot of Check-in in the navigation and the sticky save bar of the board are not part of this delivery
* Measured in Chrome at 375, 768 and 1280 px in Spanish and English with made up data: no horizontal scroll, no text under 14 px, contrast 4.5 to 1 or more, targets of 44 px or more, no overlapping text, one filled button on Today and none on Progress, only Space Grotesk and Inter, no request to another host

## Routines tab: programs, program and session (issue 133, tabs redesign, proposal D)

### Resumen

* Segunda entrega del rediseño de pestañas, sobre la base de página compartida. Cambian la lista de programas, la página del programa y una vista nueva de la sesión. Sin migración, sin dependencias nuevas, sin estilos en línea, sin fuentes externas y sin movimiento
* Lista: el programa activo es la tarjeta principal (nombre, semana N de M, entrenamientos hechos y siguiente entrenamiento), los borradores son filas tranquilas y los terminados van plegados con una línea "Terminados (N)" dentro de un `details` nativo, cerrado por defecto y sin script. El único botón relleno es Nuevo programa, en la cabecera. Importar desde archivo es un enlace de texto. Crear un programa tiene su propia página (`/app/programs/new`) con el mismo formulario y la misma acción, así la lista no crece
* Control segmentado: se dibujan solo las opciones que existen hoy (Programas). Historial (issue 152) y Ejercicios (issue 143) se agregan a la lista de `routines-nav.tsx` en el PR que construya cada una, para no dejar enlaces muertos
* Programa: cabecera con nombre, estado y datos, panel de activación solo en borradores (las reglas del ADR 0015 no cambian), selector de semana, tira de 7 días y UN día a la vez. La semana y el día van en la dirección (`?week=3&day=2`), todo se dibuja en el servidor. Contexto de la semana: fase, etiqueta, nota, kilómetros de carrera y nivel de core. Quitar sigue detrás de su confirmación y Terminar sigue en el programa activo
* Sesión (`/app/programs/[id]/sessions/[workoutId]`): bloques numerados, cada uno en su tarjeta. Un levantamiento muestra la prescripción como número grande con `prescriptionParts` (el mismo número que Hoy). Las líneas de texto libre (carrera, movilidad, solo texto) llevan relleno celeste, icono y ninguna cifra. Equipo, barra y indicación van como texto de apoyo
* Panel de inicio con tres estados según `todayAction`, las mismas reglas de Hoy: nada abierto (Empezar), este abierto (Continuar) y otro abierto (lo dice con palabras y ofrece Continuar ese). Nunca dos botones de empezar y un solo botón relleno por pantalla
* Descartar un registro abierto NO se construyó: no existe ninguna acción para eliminar un registro abierto (solo `deleteSetAction` borra series y `finishWorkoutAction` lo cierra). La base ya deja que la persona dueña lo borre (política de borrado de `workout_logs`, las series caen en cascada), pero es una acción destructiva nueva y se decide aparte. La confirmación ligera del tablero queda pendiente hasta entonces
* Cada bloque tiene su estado vacío y su estado de error con rastro en el servidor (`lib/block-trace.ts`, solo bloque y código). El peso corporal no aparece en estas pantallas, así que la preferencia de ocultarlo no tiene nada que ocultar. Las cargas siguen la regla de fallar cerrado: si el perfil no se puede leer no se muestra carga ni peso de barra, nunca un valor en kilogramos

### Summary

#### What changed

| Screen | Before | Now |
| --- | --- | --- |
| `/app/programs` | A flat list with a delete in each row, the create form and the import button below | Header with New program (the one filled button) and Import from file as a link, the sub navigation, Active program (primary card), Drafts (quiet rows), Finished (N) folded |
| `/app/programs/new` | did not exist | The create form on its own page: same `createProgramAction`, same templates |
| `/app/programs/[id]` | Every day of the week and every line on one page, with a start form per session | Week picker, strip of 7 days, one day at a time with the blocks of its sessions and a link to open each one, week context, a side card with the facts and Remove |
| `/app/programs/[id]/sessions/[workoutId]` | did not exist | Numbered blocks and the start panel |

#### Decisions

* Which program is "active" in the list: the one with `status = 'active'`, at most one by ADR 0015. The card reads its plan (sessions and the ids of their lines) and the finished workouts that point at its sessions, in one query each, both with the own person in the query. Workouts done and the next one come from `programProgress` in `lib/programs-view.ts`, tested without a database
* Counting: only sessions that can be logged count, a gym session with at least one line (`canLogSession`). A run or a rest day has nothing to finish and would make the total unreachable. A session is done when any finished workout points at it, even on another day, the same rule as the week strip of Today. The next one is the first not done that is today or later, in the order of the program
* The seven days: a program with a start date begins its week on the weekday of that date, because Today finds the session of the day inside the seven days counted from `starts_on` and the strip must say the same. Monday start gives Monday first, as in the board. A draft has no dates, so it shows the short weekday name and no number that would look like a date, and no day is "today" or "not done"
* State of a day: Done, Today, Pending, Not done (a day before today) or Free, each with icon, word and shape, plus a line of legend under the strip. It is read from finished workouts and never stored. When the finished workouts cannot be read, the strip only says which days have a session, it does not guess
* The program page no longer reads exercises or maxes, it only needs the blocks and how many lines each holds. The prescription lives on the session page
* Draft state is now a chip of the shared kind (`StatusChip` state `draft`, a pencil in a dashed outline), and `ProgramStatus` draws it, so a program state has the same shape on every screen
* The sub navigation is a `nav` of links with `aria-current="page"`, never `role="tablist"`: each option is a page of its own, nothing is hidden on the same page
* Failure rules: the program, the profile and the session stop the page when they fail. Everything else fails alone with an error state and a retry link: the list, the progress of the active card (the name and the week stay), the week, its phase (the note and the numbers stay), the finished workouts, the activation panel (without knowing the other active program, activating this one could finish it without saying so, so no form is offered), the start panel (without it nothing is offered, because another workout may be open) and the blocks (a load computed without its maxes would be wrong)
* The finished workouts of a program are read through the inner joins `workouts!inner(program_weeks!inner(program_id))` filtered by the program, so no list of ids goes into the address

#### Open points

* Discard an open workout: done in issue 155 as `discardWorkoutAction` and the `DiscardWorkout` control, an outlined control (never filled) inside the Today card and the start panel, and on the log page. No sets: one tap. With sets: a native `details` opens "Discard this log? N logged sets are lost" with Yes and Cancel, no client JavaScript, and the server refuses a log with sets unless the form carries `confirm=yes`. Known limit accepted for the pilot: a set added in another tab within the milliseconds between the last count and the delete of a log that showed no sets would go with the log. The action counts again right before an unconfirmed delete; closing the rest needs a Postgres function that counts and deletes atomically
* History (issue 152), Exercises (issue 143) and supersets (issue 146, needs a new field) are not part of this delivery
* The program page has no filled button when the program is active, as in the board: opening a session is an outline button and the filled one lives on the session
* The board shows "edited 2 days ago" on drafts, but `programs` has no edit date, so the row shows the creation day
* The edit program link of the board is not drawn: there is no program editor yet
* The workout log page keeps its current layout, its redesign is not part of this issue
* Measured in Chrome at 375, 768 and 1280 px in Spanish and English with made up data: no horizontal scroll, no text under 14 px, contrast 4.5 to 1 or more, targets of 44 px or more, no overlapping text, one filled button on the list, on a draft and on each state of the session, none on an active program, only Space Grotesk and Inter, no request to another host

### Copy rule: the word is rutina

* Regla: la palabra para la persona es "rutina" (en inglés "routine"), "program" es la palabra del código, la base de datos y las rutas (`/programs`). Ningún mensaje de `messages/es.json`, `messages/en.json` ni de `packages/shared` dice "programa" ni "program" para esa cosa
* Rule: the user facing word is "routine" (in Spanish "rutina"), "program" is the word of the code, the database and the routes (`/programs`). No message in `messages/es.json`, `messages/en.json` or `packages/shared` says "programa" or "program" for that thing

## Progress dashboard (issue 134, tabs redesign, proposal E)

### Resumen

* Progreso pasa de una lista a un panel: cuatro tarjetas de resumen, el peso con periodo, entrenamientos por semana, maximos y una grafica pequena por ejercicio. Sin migracion, sin dependencias, sin estilos en linea, sin movimiento
* Excepcion aprobada por el dueno, solo para la grafica grande del peso de Progreso: relleno `tint` bajo la linea y cifras en el eje vertical. La regla de "Dashboard key data" (sin area de color, sin ejes con cifras) sigue para cualquier otra grafica del peso. Sigue sin haber linea de meta, flechas, diferencias, porcentajes ni colores de juicio, y la linea une los registros con segmentos rectos, sin suavizar
* Periodos 1 mes (30 dias), 3 meses (90, por defecto), 6 meses (180) y 1 ano (365), como enlaces con `?period=` validado contra una lista fija, sin JavaScript. Se leen hasta 800 filas del periodo, de la mas reciente a la mas antigua, y se avisa si se corto. Los periodos largos se aceptan
* Tarjetas de resumen coloreadas por posicion (azul rey, marino, azul cielo, celeste), nunca por valor. Con el peso oculto o el perfil ilegible no se dibuja la tarjeta del peso y no se consulta
* Cada bloque tiene estado vacio, pocos puntos y error propios, con `lib/block-trace.ts`. Un perfil ilegible oculta peso, cargas y maximos (sin kilos por defecto). Los maximos se muestran sin la palabra "record" y sin puntos
* Queda abierto en el issue 134: la grafica por ejercicio con meses para los maximos, y el sueno y esfuerzo del check-in

### Summary

#### What changed

* The tab is a dashboard in this order: Summary (four cards), Weight, Workouts per week next to Maxes (from 1280 px, stacked below), Loads per exercise. One filled button: none, Progress reads
* Periods: 1 month is 30 days, 3 months 90 (default), 6 months 180 and 1 year 365, days counted back from today in the time zone of the person
* New pure logic in `lib/progress-data.ts` (periods, line geometry, weeks, exercise series), tested without a database. `weightTrend` takes a period and drops weights the database would refuse (20 to 500 kg). `weightSparkline` and its component are replaced by the generalized `lineGeometry` and `LineChart`

#### Exception to the weight chart rule

* Owner decision: the large weight chart of Progress may have the tint fill and numbers on the vertical axis. The sparkline rules of "Dashboard key data" stay for every other chart of the weight (no area, no axis numbers). Everything else of the weight rules stays: one neutral royal line, no goal, no arrow, no change, no percentage, no colour of judgment
* The axis numbers are real text of 14 px outside the SVG, spread with the layout (`justify-between` for the vertical numbers, four dates at 0, 1/3, 2/3 and the end), because an SVG scales its text down on a phone. The guide lines are whole numbers and the box is widened to them, so the labels always sit on a line
* The scale is centred on the data with a tenth of margin and is never narrower than 2 kg or 4 lb. Dots are zero length segments with round caps and `non-scaling-stroke`, so they stay round when the SVG is stretched. Past 40 entries only the line is drawn
* Same day with two weights: one is kept by a deterministic but arbitrary rule (the highest id, ids are random uuids), the same one Today uses, not "the last one received". Fewer than two entries in the period: no chart, a line says so. The picture has an accessible name with the period, the count and the lowest and highest weight, and the table of dates and weights, newest first, holds the same points that are drawn

#### Other blocks

* Workouts per week: eight weeks (Monday to Sunday), finished workouts of the own person by `performed_on`. Royal bars for finished weeks, tint with a dashed outline for the week in progress, the number above each bar, the scale from 0 to 6 or the busiest week. Text equivalent as the name of the image and as visible text
* Maxes: the existing component, each row now a link to the maxes screen
* Loads per exercise: the heaviest set per session of the last five sessions of the six exercises trained most recently, each with its own scale (minimum range 10 kg or 20 lb), the latest value and date, and the five values as text. The way of reading the load trained last is followed, so total and per dumbbell are never mixed. The card is a link to the existing page of the exercise, which keeps working, and the folded list of all exercises stays under the cards
* The card "Heaviest load, last exercise" is the last point of the small chart of the exercise of the latest completed set

#### Failure rules

* Each block fails alone with an icon, words and a retry link, and is traced with the block name and the error code only. A row that does not fit its schema fails its block, never the page. The list of sets failing no longer stops the page: loads and the load card show the error state
* A profile that cannot be read: no weight, no load and no max (the unit is unknown, never kilograms), and the sets are not read. The day of the person is unknown too (the time zone would fall back to UTC), so the summary cards, the weekly bars and every count by day are not drawn and their rows are not read: fail closed, never a wrong day
* A weight read that hits its limit starts the chart and its first date at the oldest day that was read, says so in the accessible name, the table caption and the range text, and keeps the visible note. The latest weight is read up to today, a few rows at a time, and takes the first plausible one, so a future or refused newest row cannot hide older valid ones
* The retry link of a failed block keeps the chosen `?period=`. The subtitle of the summary does not count the cards, because the number drawn changes

#### Differences from the board

* No label bubble on the last point of the weight chart: the value and date are in the header of the card. No icons on the summary cards. Maxes stay a quiet list, with the "Log a max" outline button only in the empty state
* "Hide my weight" links to `/app/account#settings`, the profile form with the checkbox of ADR 0017. PR 159 (account page) merges settings into it and turns `/app/settings` into a redirect, so this PR merges after 159. Before it, the link still works: the account page opens and the anchor is simply missing
* The word "records" is not used for weight entries or maxes: "entries"

#### Open points

* The chart by month of the maxes per exercise and the sleep and effort view of the check-in, both named in the issue, are not part of this delivery. They are the second delivery, below
* Decimal separator by language is still the separate change noted before (`78.5 kg` in Spanish)
* Measured in Chrome at 375, 768, 1024 and 1280 px in Spanish and English with made up data in eight states (full, few points, one entry, empty, hidden weight, block errors, unreadable profile, pounds): no horizontal scroll, no text under 14 px, contrast 4.5 to 1 or more, targets of 44 px or more, no overlapping text, no filled button, only Space Grotesk and Inter, no request to another host

## Today grid (issue 132, proposal E, layout only)

### Resumen

* Hoy pasa a una cuadrícula: una columna en móvil, dos columnas desde 768 px (entrenamiento arriba, falta por hacer y semana en fila, datos clave) y doce columnas desde 1180 px (entrenamiento 7, falta por hacer y semana 5, datos clave abajo)
* Mismos bloques, mismo texto, mismos datos y mismos estados. "Falta por hacer" pasa a tarjeta de nivel secundario para alinear la columna
* El orden del DOM no cambia y es también el orden visual: entrenamiento, falta por hacer, semana, datos clave. Diferencia con el tablero: allí la semana va antes que falta por hacer; aquí falta por hacer va arriba o a la izquierda para que el teclado y el lector de pantalla sigan lo que se ve. Las tarjetas no se estiran, solo se alinean por arriba
* Un punto de corte nuevo como token, `--breakpoint-wide: 1180px`, para que su variante se ordene después de `md:`

### Summary

* Today becomes a grid: one column on a phone, two from 768 px (workout on top, to do and week side by side, key data) and twelve from 1180 px (workout 7, to do and week 5, key data below)
* Same blocks, copy, data and states. "Still to do" becomes a secondary card so the column lines up
* The DOM order does not change and is also the visual order: workout, to do, week, key data. Difference from the board: there the week comes before to do; here to do is above or on the left so keyboard and screen reader order match what is seen. Cards are not stretched, only top aligned
* One new breakpoint as a token, `--breakpoint-wide: 1180px`, so its variant sorts after `md:`

## Today shows exercise groups (issue 132)

### Resumen

* La tarjeta del entrenamiento de hoy muestra los grupos de ejercicios seguidos (biserie, triserie, circuito, ADR 0022): el mismo `GroupCard` con la letra, el nombre, las rondas y el descanso, y cada ejercicio con su número (A1, A2). Un grupo con descanso nulo no dice descanso
* Un grupo nunca se parte: la tarjeta lista hasta 3 líneas, pero un grupo que cabe en lo que queda entra entero, uno que no cabe corta la lista (el primero siempre entra) y "Y N líneas más" cuenta el resto. Excepción documentada: un primer grupo mayor que el límite (un circuito de hasta 10 líneas) se lista entero, así que la tarjeta puede listar más de 3 líneas. El resumen de la tarjeta añade "N grupos de ejercicios seguidos" cuando hay
* Los bloques se ordenan de uno en uno, porque la letra nombra el grupo solo dentro de su bloque. La función pura está en `lib/today-entries.ts` y usa `arrangeGroups` y `groupOf` de `packages/shared`
* Falta por hacer ya tenía el check-in de hoy y el aviso semanal del peso (ocultable, falla cerrado), así que esta entrega no los cambia. Sin migración: solo se leen las cuatro columnas de grupo de la semana planificada, con las mismas reglas de RLS
* Solo se muestra lo prescrito. Lo realizado sigue en el registro

### Summary

* The card of today's workout shows the groups of exercises done back to back (superset, triset, circuit, ADR 0022): the same `GroupCard` with the letter, the name, the rounds and the rest, and each exercise with its number (A1, A2). A group with a null rest does not say rest
* A group is never cut: the card lists up to 3 lines, but a group that fits what is left goes in whole, one that does not fit stops the list (the first one always goes in) and "And N more lines" counts the rest. Documented exception: a first group bigger than the budget (a circuit of up to 10 lines) is listed whole, so the card can list more than 3 lines. The summary line of the card adds "N groups done back to back" when there are any
* Blocks are arranged one at a time, because the letter names a group only inside its block. The pure function is `lib/today-entries.ts` and it uses `arrangeGroups` and `groupOf` from `packages/shared`
* Still to do already had the check-in of today and the weekly weight reminder (hideable, fails closed), so this delivery does not change them. No migration: only the four group columns of the planned week are read, under the same RLS rules
* Only what is prescribed is shown. What was performed stays in the log
* Today is no longer "not changed" as ADR 0022 said for phase 2: it is the one place of the home screen that now draws a group
* Measured in Chrome at 320, 375, 768, 1024 and 1280 px in Spanish and English with made up data in four states (superset with a plain line, circuit with long names, triset with no rest, no groups): no horizontal scroll, no text under 14 px, contrast 4.5 to 1 or more, targets of 44 px or more, no overlapping text, one filled button, no request to another host

## Exercise library screen (issue 143)

### Resumen

* Ejercicios es la segunda opcion de Rutinas (`/app/programs/exercises`, ficha en `/[id]`, `/new` y `/[id]/edit`). Cuelga de `/app/programs`, asi Rutinas sigue activa sin tocar la navegacion. El control segmentado ya muestra "Mis rutinas" y "Ejercicios"
* La lista busca por nombre en es y en, sin importar mayusculas ni acentos, en el servidor con `q` (maximo 80 caracteres, sin caracteres de control). El texto nunca entra en una consulta: se lee un lote acotado (1000) con los filtros de origen, categoria y equipo (listas blancas) y se compara en codigo. Si la lectura llega al limite la pantalla lo dice. Paginas de 20, `page` validado
* Una sola etiqueta tranquila, "Propio". Un solo boton relleno por pantalla: "Nuevo ejercicio" en la lista y el guardado en los formularios. Editar y eliminar son contornos, eliminar con `details` y sin JavaScript de cliente
* Ejercicios propios: crear, editar nombres es y en, descripcion, categoria y equipo, y eliminar. Todo por server actions con zod, POST, `created_by` y `is_public = false` en cada consulta ademas de RLS (`exercises_*` y `exercise_translations_write` de la migracion 0001). El slug sale del nombre con la regla del importador, evita todo slug visible y reintenta si otro lo tomo antes. El slug no cambia al renombrar
* Eliminar: las llaves foraneas de lineas de rutina (`workout_exercises`) y maximos (`one_rep_maxes`) son `ON DELETE CASCADE`, asi que la base de datos borraria esas filas en silencio. La app es mas estricta: una linea, una serie registrada, un maximo o una prescripcion guardada por un entrenamiento (`workout_log_prescriptions`, su `exercise_id` no tiene llave foranea) bloquea el borrado, con el mismo conteo en la ficha y en la accion. Las series ya las protege la base (`NO ACTION`). Limite aceptado: una linea agregada en otra pestana entre el conteo y el borrado se iria con el ejercicio. Cerrarlo pide una funcion de Postgres atomica, seguimiento en #162. Unir con un ejercicio publico: #163
* Filtro por musculo (`muscle`, lista blanca de `exerciseMuscleIds`, aplicado en codigo como la busqueda) y, en la ficha, el enlace "Ver mi historial" cuando hay series registradas. Los musculos de la fila se ven desde 640 px y para lectores de pantalla siempre (`sr-only`)
* Sin migracion. Fuera de esta entrega: unir un ejercicio propio con uno publico (mover lineas sin perder historial), figuras animadas (issue 48), alias, editar musculos de un ejercicio propio, el panel de detalle al lado de la lista y "como hacerlo" del tablero

### Summary

* Exercises is the second option of Routines (`/app/programs/exercises`, detail at `/[id]`, `/new` and `/[id]/edit`). It lives under `/app/programs`, so Routines stays active with no navigation change. The segmented control now shows "My routines" and "Exercises"
* The list searches by name in es and en, ignoring case and accents, on the server with `q` (80 characters at most, no control characters). The text never enters a query: a bounded batch (1000) is read with the origin, category and equipment filters (whitelists) and compared in code. If the read reaches the limit the screen says so. Pages of 20, `page` validated
* One quiet chip, "Own". One filled button per screen: "New exercise" on the list and the save button on the forms. Edit and Delete are outlines, Delete uses a `details` with no client JavaScript
* Own exercises: create, edit es and en names, description, category and equipment, and delete. All through server actions with zod, POST, `created_by` and `is_public = false` in every query on top of RLS (`exercises_*` and `exercise_translations_write` of migration 0001). The slug comes from the name with the importer rule, avoids every visible slug and retries if another request took it first. The slug does not change on rename
* Delete: the foreign keys of routine lines (`workout_exercises`) and maxes (`one_rep_maxes`) are `ON DELETE CASCADE`, so the database would silently remove those rows. The app is stricter: a line, a logged set, a max or a prescription kept by a workout (`workout_log_prescriptions`, its `exercise_id` has no foreign key) blocks the delete, with the same count on the detail page and in the action. Sets are also protected by the database (`NO ACTION`). Accepted limit: a line added in another tab between the count and the delete would go with the exercise. Closing it needs an atomic Postgres function, follow up in #162. Merging into a public exercise: #163
* Muscle filter (`muscle`, whitelist of `exerciseMuscleIds`, applied in code like the search) and, on the detail, the "See my history" link when there are logged sets. The muscles of a row show from 640 px and always for screen readers (`sr-only`)
* No migration. Left out: merging an own exercise into a public one (moving lines without losing history), animated figures (issue 48), aliases, editing the muscles of an own exercise, the detail panel beside the list and the "how to" steps of the board

## Check-in tab (issue 135)

### Resumen

* La pestaña Check-in usa la anatomía de página: cabecera con el estado del día junto al título, cinco bloques (Sueño, Cómo te sientes, Molestias, Notas y el Peso en su propio formulario), tira de 7 días de solo lectura con icono y palabra, y un único botón relleno, Guardar check-in
* Refinado respecto al tablero por la prominencia del aviso: en móvil y tableta el aviso "Cuándo parar" va justo bajo la cabecera, como en la página anterior, y desde 1280 px vive en una columna derecha fija junto con el selector de día y la tira. El tablero lo ponía al final. El peso queda después de Notas porque es un formulario aparte con su propia acción
* El selector de día pasa a un `details` compacto cerca del inicio, antes del formulario largo, sin cambiar el formulario GET ni la validación
* Barra de guardar: pegajosa sobre el menú inferior en pantallas de menos de 1024 px y de al menos 32 rem de alto, estática en escritorio y en alturas cortas (también con zoom del 200 por ciento). Una sola variable CSS fija el espacio de la barra para el relleno de desplazamiento y el margen del aviso de molestia fuerte, que se muestra en una región viva y se desplaza a la vista al aparecer. El foco por teclado nunca queda bajo la barra
* Pendiente: revisión en un teléfono real (iOS Safari y Android Chrome, con el teclado abierto y al 200 por ciento), por el dueño

### Summary

* The Check-in tab uses the page anatomy: a header with the status of the day beside the title, five blocks (Sleep, How you feel, Discomfort, Notes and the Weight in its own form), a read only 7 day strip with icon and word, and one filled button, Save check-in
* Refined from the board for the prominence of the notice: on a phone and a tablet the "When to stop" notice sits right under the header, as in the old page, and from 1280 px it lives in a sticky right column with the day picker and the strip. The board put it at the end. The weight stays after Notes because it is a separate form with its own action
* The day picker becomes a compact `details` near the top, before the long form, with the GET form and its validation unchanged
* Save bar: sticky above the bottom navigation below 1024 px and at least 32 rem tall, static on a desktop and on short heights (also at 200 percent zoom). One CSS variable sets the room of the bar for the scroll padding and for the scroll margin of the strong discomfort notice, which shows in a live region and is scrolled into view when it appears. Keyboard focus never ends under the bar
* Pending: a check on a real phone (iOS Safari and Android Chrome, with the keyboard open and at 200 percent) by the owner

## History and the finished workout (issue 152, proposal F)

### Resumen

* Historial es la tercera opcion de Rutinas (`/app/programs/history`, el orden es Mis rutinas, Ejercicios, Historial) y cuelga de `/app/programs`, asi Rutinas sigue activa. El control segmentado pasa a tres opciones y usa el espaciado compacto para caber en 375 px
* Lista de entrenamientos terminados (`ended_at` no nulo, `user_id` de la persona y RLS debajo), del mas reciente al mas antiguo, agrupada por mes. Cada fila es un enlace entero con fecha, titulo, rutina y semana, "N de M series" como texto y la duracion. Sin porcentaje, sin marca de completo, sin puntos ni comparaciones
* Filtros Mes y Rutina como `details` nativos con enlaces y los parametros `mes` (YYYY-MM), `rutina` (uuid de una rutina propia) y `pagina` (entero). Listas blancas y formatos estrictos, el primer valor de un arreglo o parametro repetido, lo desconocido vuelve al valor por defecto. Paginas de 20 con Anterior y Siguiente de contorno, y el mes continua entre paginas
* Sin boton relleno en la lista. Cada bloque falla solo (fila del abierto, filtros, lista, series de la pagina) con icono, palabras y enlace, y rastro en el servidor con `traceBlock` (bloque y codigo)
* Detalle del entrenamiento terminado rediseñado: Prescrito (la copia guardada, `workout_log_prescriptions`) junto a Realizado (las series como se registraron), bloques numerados, lineas de texto libre sin series, nota del dia y variantes. Un entrenamiento abierto conserva la pagina de registro sin cambios
* Sin migracion y sin dependencias nuevas

### Summary

* History is the third option of Routines (`/app/programs/history`, order My routines, Exercises, History) and hangs from `/app/programs`, so Routines stays active. The segmented control now has three options and uses the compact spacing to fit 375 px
* The list shows finished workouts (`ended_at` not null, the own `user_id`, RLS underneath), newest first, grouped by month. Each row is one whole link with date, title, routine and week, "N of M sets" as text and the duration. No percentage, no completion mark, no points, no comparisons
* Filters Month and Routine are native `details` with links and the params `mes` (YYYY-MM), `rutina` (uuid of an own routine) and `pagina` (integer). Whitelists and strict formats (`parseHistoryQuery` in `packages/shared`), the first value of an array or a repeated param, unknown values fall back. Pages of 20 with outline Previous and Next, and a month continues across pages
* No filled button on the list. Each block fails alone (open row, filters, list, sets of the page) with an icon, words and a link, traced on the server with `traceBlock` (block and code only)
* The finished workout detail is redesigned: Prescribed (the saved copy) beside Performed (the sets as recorded), numbered blocks, free text lines with no sets, the note of the day and the variants. An open workout keeps the logging page untouched

### Decisions

* Month grouping and the Month filter use `performed_on`, the calendar day that the server action computes from the time zone of the profile (UTC when it is not valid) when the workout starts, not a database default. `ended_at` (UTC) is never used for the day, so a workout that ends after midnight UTC stays in its month. Order: `performed_on`, `ended_at`, `id`, all descending, a stable order for pagination
* Queries: one query with `count: exact` and `range` reads the page plus one row on each side (to say that a month continues), the sets of the page are counted from `set_logs` and `workout_log_prescriptions` for the ids of that page only (limit 1000, a read that reaches it is treated as failed instead of shown wrong). Routine filter: inner joins `workouts!inner(program_weeks!inner(program_id))` like the routines screen. A page past the end falls back to page 1 (PostgREST answers PGRST103) or to the last one
* Sets text: done sets count at most the sets each saved line prescribed ("16 of 18"), sets of no line of the copy are not counted. Without a copy or without prescribed sets it is "N sets", a run is "No sets, N notes"
* Filters: months run from the first to the last finished workout (newest 60), routines are the own ones (up to 100). If the filters cannot be read the routine filter is dropped and the list still shows, with a message
* Detail: blocks come from the sections of the routine as it is now, because the copy does not store sections. A line the routine no longer has goes in its own last block, and with no readable routine all lines are one plain list. Old workouts without a copy fall back to today's routine with a notice. The routine changed variant is `comparisonSource` "partial". Loads are shown as recorded (the typed value when the unit matches), the rule of the load is said in words, and nothing is recomputed from the maxes of today. A profile that cannot be read hides every load and the bar weight (never kilograms) and the hours
* The list shows the title, the routine name and the week of the CURRENT routine, read through the workout the log points at. A log whose workout is gone (`workout_id` null) but that has a saved copy is not a free workout: the row says "Workout" and "Removed routine", like the detail. Without a copy it is "Free workout"
* Finished sets can no longer be deleted from the UI. That is intended: the history is read only. Closed in the database by migration 0034 (issue 181, ADR 0024): a trigger refuses to delete a set of a finished workout, `workout_logs_delete` only lets the owner delete an open log, and `deleteSetAction` shows a safe message for the refusal
* Dropped on purpose from the old finished page: the comparison words per set (below, met, above, issue 131 forbids judgements), the "saved session" and the "partial" notes as small text (now notices with icon and words), the delete button of each set, the Back to workouts link (now Back to History), and the weekday of the planned session. Sets recorded against a free text line are shown in a Performed box under the note, never hidden. The bar weight recorded with a set shows under its load when the unit is known
* Body weight is never read or shown. The word "peso corporal" only appears as the load type of a bodyweight line, as in the board

### Open questions of the board, answered with the simplest safe option

* Open workout row: kept, quiet, with an outline Continue
* 20 per page with Previous and Next. Filters as native dropdowns. "No sets, N notes" kept
* Free workouts are not filterable by routine (the routine filter uses an inner join), they show with "No routine" in the unfiltered list
* Kilograms per set are shown in the detail, as recorded. No previous or next workout links in the detail
* The note of the day is drawn unchanged (escaped text, line breaks kept)
* The redesign of the detail is done in this same issue

### Differences from the board

* The rest period was not shown in the Prescribed box of a saved copy because the copy had no rest column (migration 0016 and 0029). Migration 0034 (issue 182, ADR 0024) adds `rest_seconds` to the copy, so it is shown from the copy. Copies saved before stay without it and show nothing. A workout with no copy at all reads today's routine
* The filter panels open inline under their button, not as a floating layer, so nothing overlaps on a phone
* "Semana N de M" is shown in the detail and "semana N" in the list
* No link to the previous or next workout, no "improvement" or score of any kind

### Open points

* The rest period in a saved copy: done in migration 0034 (#182, ADR 0024)
* Deleting a set of a finished workout: closed in the database (#181, ADR 0024)
* Filtering free workouts, and exact totals per month, were left out

## Progress, maxes by month and sleep and effort (issue 134, second delivery)

### Resumen

* Progreso suma dos bloques de solo lectura, sin migracion y sin tocar ninguna base: Maximos por mes y Sueno y esfuerzo. Leen tablas que ya existen bajo RLS (`one_rep_maxes`, `daily_check_ins`), siempre con el filtro `user_id` de la propia persona
* Maximos por mes: una tarjeta por ejercicio (los 6 con el maximo mas reciente) con el maximo actual, su fecha y su tipo (probado, estimado o escrito a mano) en texto, una linea pequena de los ultimos 12 meses y los mismos valores escritos debajo. Las correcciones se respetan: una fila reemplazada no sale ni en los meses ni como maximo actual. Cada mes muestra el ultimo maximo medido en ese mes, los meses sin maximo no se inventan. Con menos de dos meses no hay linea, solo el texto. Sin maximos la seccion no se dibuja, el bloque de Maximos de arriba ya explica como registrar el primero
* Sueno y esfuerzo del check-in, solo para la propia persona: horas de sueno y esfuerzo de la sesion, cada una con su linea y su escala, el ultimo valor con su fecha, el rango en texto y una tabla con todos los valores (tambien la calidad del sueno, como "4 de 5"). Con menos de dos dias con dato no se dibuja nada, solo una linea que dice que falta. Sin palabras de juicio, sin metas, sin lenguaje medico, sin puntos ni records
* Selector de periodo propio para el sueno (`?sleep=1m|3m|6m|1y`, por defecto 3 meses), como enlaces que funcionan sin JavaScript y que conservan el periodo del peso (`?period=`) y viceversa. El peso sigue con sus enlaces de siempre cuando el periodo del sueno es el predeterminado
* Donde viven las cargas por ejercicio (la pregunta abierta de los comentarios del issue): en Progreso. La seccion "Cargas por ejercicio" con una tarjeta pequena por ejercicio (entregada en el PR 160) es el lugar definitivo, y cada tarjeta enlaza a la pagina del ejercicio (`/app/progress/[exerciseId]`) con el detalle completo. No vuelven a Hoy, el tablero aprobado de Hoy no las incluye. El panel de Hoy se queda como esta
* Fallo cerrado: sin perfil legible no hay unidad ni dia de la persona, asi que no se leen ni se dibujan maximos, sueno ni esfuerzo. Con el peso oculto (ADR 0017) el peso no se consulta, y el sueno no depende de esa preferencia

### Summary

#### Decisions

* Maxes by month use a fixed window of the last 12 months, not the period selector: maxes are entered rarely, and a 1 month window would almost never hold two of them. The window starts on the first day of the oldest month, the month of today included
* One value per month: the newest non replaced row measured in that month, by the same order as the maxes screen (`compareMaxesNewestFirst`). A tested max and an estimate of the same month are separate rows, so the winner keeps its own type and the type is written next to each month. Lines can therefore mix tested and estimated values; the text always says which is which
* The current max is `currentMaxes` over every row read (not only the 12 months), so it matches the maxes screen. If it is older than the window the card shows it and says no max was entered in the last 12 months
* Rounding: `displayWeight` rounds to 0.25 kg or 0.5 lb when the number is converted, that is when the typed unit differs from the unit of the profile and for estimates (they have no typed value). The text and the chart use the same function, so they agree, but a converted value can differ slightly from the exact number
* A row dated after today is left out of the months and of the current max of this block, so a card never shows a future date next to "no max in the last 12 months"
* The chart plots the number the person typed when it is in their unit (`displayWeight` with the entered value), so the line, the text and the maxes screen agree. Dates are placed on the calendar between the first day of the window and today, so two months apart look further than one month apart
* Same chart component as the loads: one royal line, straight segments between real entries, no area, no axis numbers (the exception of this ADR is for the large weight chart only), the picture is `role="img"` with a name that has the count and the lowest and highest value, and the full values are visible text in the same card
* Rows read: no new query for the maxes (the page already reads the newest 500 maxes and all the corrections). Sleep adds one query on `daily_check_ins` with columns `checked_on, sleep_hours, sleep_quality, session_effort` (never the notes), `user_id` equal to the person, the period range and a limit of 400. The table has no coach scope (ADR 0010) and admins get nothing, so the database, not only the page, keeps it private
* Sleep scale: minimum span of 2 hours and 3 steps of effort, centred on the data with a tenth of margin, as for the weight, so a small change never looks big. No moving average. Values the database would refuse (hours outside 0 to 24, quality outside 1 to 5, effort outside 1 to 10) are dropped, never drawn
* Words: "Hours slept", "Effort of the session", "Sleep quality" with "n of 5" and "n of 10". The labels of the check-in scale ("Poor", "Good") are not reused here, because next to a line they would read as a grade. A test fails if the sleep texts contain judgment, medical, score or record words in either language
* Each block fails alone with an icon, words and a retry link that keeps both periods, and is traced with the block name and the error code only (`lib/block-trace.ts`)

#### Differences from the board

* The board has no sleep view and no maxes by month. Both are new here, in the same visual language (secondary cards, royal line, 14 px support text). Position: Maxes by month right after the Maxes list, Sleep and effort last, before the link back
* No button: Progress reads. The period selector is the same segmented control of links as the weight

#### Open points

* Sleep and effort use the same four periods as the weight; a moving average and a chart of sleep quality were left out on purpose
* Only the 6 most recent exercises get a card; the maxes screen lists all of them. The owner can ask for more or for a fold
* Decimal separator: hours use the language of the page (7,5 h in Spanish) through ICU. The weight still follows the older note ("78.5 kg" in Spanish)
