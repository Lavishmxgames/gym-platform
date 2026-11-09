# ADR 0014: Design direction Stone and royal blue

* Status: proposed, becomes accepted when the PR merges and the owner reviews the look on a real browser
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
* Grafica del peso: una sola linea azul rey (`royal`) con puntos pequenos, dibujada en el servidor como SVG, con los pesos de los ultimos 90 dias en la zona horaria de la persona. Con un solo peso o ninguno no se dibuja. Sin linea de meta, sin area de color, sin ejes con cifras, sin flechas ni diferencia, sin colores de juicio
* La escala vertical se centra en el rango de los datos y nunca es mas estrecha que 2 kg o 4 lb, con un margen de una decima arriba y abajo, para que una variacion pequena no parezca grande
* La grafica es accesible: `role="img"` con un `aria-label` (registros, minimo y maximo), el rango escrito como texto visible de 14 px y una tabla de fecha y peso dentro de un `details`. Con mas de 40 registros se dibuja solo la linea. Si un dia tiene mas de un peso se usa el ultimo recibido
* Pendiente de decidir (issues 132 y 136): dejar que cada persona oculte el peso, y su grafica, del panel desde sus preferencias. Necesita un ajuste guardado en el perfil y no se implementa aqui. Hasta entonces el peso se muestra siempre en el panel de su propia persona. Decidido en el ADR 0017 (migracion 0028)
* Check-ins: dias distintos con check-in entre hoy y los 6 dias anteriores, en la zona horaria de la persona, como texto "N de 7 dias". Ultimo entrenamiento: fecha y titulo del ultimo registro con `ended_at`, o "Entrenamiento libre" si no seguia un entrenamiento del programa, y un aviso con icono y palabra si hay uno en curso

### Summary

* The dashboard opens with a "Key data" region (one h2) and three tiles: latest weight, last finished workout and check-ins of the last 7 days. All of it is read on the server with the session of the person and the own id in every query, with no service key, no function and no migration
* Weight rule: weight is shown as a data point, not as a grade. Only the value and its date, in the unit of the profile and with the same rounding as the check-in page. No arrows, no change since the previous weight, no colours of good or bad, no goal, no percentage and no comparison. With no weight it says "Log your weight" with the link and shows no number
* Weight chart: a single royal blue line with small dots, drawn on the server as SVG, with the weights of the last 90 days in the time zone of the person. With one weight or none it is not drawn. No goal line, no coloured area, no axis with numbers, no arrows or difference, no colours of judgment
* The vertical scale is centred on the range of the data and is never narrower than 2 kg or 4 lb, with a tenth of margin above and below, so a small change does not look big
* The chart is accessible: `role="img"` with an `aria-label` (records, lowest and highest), the range written as visible 14 px text and a date and weight table inside a `details`. Past 40 records only the line is drawn. When a day has more than one weight the last one received is used (`body_metrics` has no time of its own, rows are ordered by day and id)
* Pending decision (issues 132 and 136): let each person hide the weight, and its chart, from the dashboard in their preferences. It needs a stored profile setting and is not implemented here. Until then the weight always shows on the dashboard of its own person. Decided in ADR 0017 (migration 0028)
* Check-ins: different days with a check-in from today back 6 days, in the time zone of the person, as the text "N of 7 days". Last workout: date and title of the latest log with `ended_at`, or "Free workout" when it did not follow a planned session, and a notice with icon and word when one is in progress
* Colour pairs: ink, gray and royal on surface, already in the contrast table. The scan of class strings now also reads `key-data-card.tsx` and `weight-sparkline.tsx`
