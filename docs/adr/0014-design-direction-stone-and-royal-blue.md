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
