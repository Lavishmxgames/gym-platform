# ADR 0014: Design direction Stone and royal blue

Español: [0014-design-direction-stone-and-royal-blue.es.md](0014-design-direction-stone-and-royal-blue.es.md)

* Status: accepted on 2026-11-15, the owner reviewed the screens on a real phone and approved them. Screen reader review and a check on more devices stay as ongoing work
* Date: 2026-11-08
* Amended by: its own addenda 2026-11-29 (one filled button in the open workout, and finishing from the top and from Today) 2026-12-26 (Today in proposal B and motion on Today, accepted) and 2026-12-27 (Today on desktop, proposed)

## Summary

* Visual direction chosen by the owner: C, "Stone and royal blue". Warm neutrals such as stone, a royal blue for actions and links, and a navy blue for the cover and the dark bands
* The colors live only once, in the `@theme` block of `apps/web/src/app/globals.css`, with semantic names. A test computes the contrast of each text pair from those values and fails if it drops below 4.5 (3 for large text)
* Typography: Playfair Display (serif) only in the h1, h2 and h3 headings of the public home page. Space Grotesk in the headings of the rest of the site and of the whole app, and Inter for the text. All with `next/font` (hosted on our server at build time, with no call to Google). The serif is declared on the home page, so the app does not download it
* Motion exists only on the public home page, with CSS, and always inside `prefers-reduced-motion: no-preference`. The screens of the app stay still
* Sage (calm greens) was a proposal and was dropped. The cover left space for photography with no invented filler images, and the home page now shows six own gym photos, see the Photography section
* First step of issue 84: design base and home page. The app screens are redesigned one by one in the next steps

## Context

* A request asked for an own identity and design system. The references shared with it are inspiration only, no assets, code or copy were taken from them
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

* The home page uses no stock or invented filler images. Real photos need an `alt` text, and the CSP rule `img-src 'self'` allows them from our own origin
* Addendum 2026-12-26 (issue 168): the home page shows six own gym photos in a strip between the marquee and the Train section. They are WebP in three widths with no metadata (no EXIF, no GPS), lazy loaded, with width, height, `srcSet`, `sizes` and a short alt text in es and en, and no text over them. It is a plain `img` and not `next/image`, because `next/image` writes a `style` attribute and ADR 0008 allows none. Origin and license notes are in `docs/image-credits.md`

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
* Add real photography to the home page: done on 2026-12-26 with six photos, see Photography. More photos or a crop of the visible brands wait for the owner
* The exercise animations are issue 48
* The mascot is issue 86

## Step 2a: app shell and dashboard (issue 84)

### Details

* All the routes under `/[locale]/app/**` share a frame: a navy sidebar from 1024 px and a bottom bar below. It lives in `app/[locale]/app/layout.tsx` and only draws navigation, it does not read data or authorize. Each page still asks for the session and the database still applies RLS
* Items: Today, Routines, Progress, Check-in, My account. Routines includes `/app/programs` and `/app/log`, Progress includes `/app/progress` and `/app/maxes`, My account includes `/app/account` and `/app/settings`. Settings, language and sign out go in the foot of the sidebar and in the header on narrow screens
* `/app` is now the dashboard: today's workout (prescribed and performed in separate regions), check-in and weight reminder, maxes, progress and week. Everything is read on the server with the session of the person, with no service key and no new functions
* Decisions for the owner: the app cannot mark a program as active or set `starts_on`. The dashboard follows the active program and, if there is none, the newest draft. Without a start date it shows the first week and says so on the screen

### Summary

* Shell: `AppShell` (server) plus `AppNav` (client, only to read the path and set `aria-current="page"`). The sidebar and the bottom bar are the same list, the stylesheet hides one, so there is a single navigation for assistive technology. The pages keep their own `main`, the skip link of the locale layout still points at it
* Data: profile, programs with their week numbers, today's check-in, latest weight, logs of the week with their sets, maxes with corrections, then the planned week, the history of the exercise trained last, exercise names and the maxes of today's lines. Every query names the own person. A failed query throws (no empty box for an outage), an empty answer is an empty state with a next step
* Reused: `prescriptionText` (same prescribed load as the program page), `currentMaxes` and `correctionRows`, `maxWeightText` (moved from the maxes page to `lib/maxes-data.ts`), `weightReminderDue` (same rule as the check-in page), `buildHistory` and `chartSeries`, `startPlannedWorkoutAction` for the log button
* Rules of the panel, in `lib/dashboard-data.ts`: a line is done when the sets performed reach the sets prescribed; a day is done when each of its sessions has a finished log in the week; the week of the program comes from `starts_on`, the first week without it, and "ended" past the last week
* Chart: plain SVG on the server, `role="img"` with an `aria-label`, and the same values as a visible list. If the last exercise has no load it draws the best value per session
* Colour pairs added to the contrast test: ink on tint, navy on tint, tint on royal. The scan of class strings now also reads the shell and the dashboard components
* Not checked by eye with a real session: the data driven pages need Supabase. The components were looked at on a temporary preview page (deleted) at 1440, 1024 and 390 px

### Corrections after review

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

### Details

* `/app/check-in` and `/app/maxes` use the new `PageHeader` (eyebrow, a single h1, a 16 px gray intro), `Panel` cards and the shared `Button`. Only the look changes: actions, validation, ids, `aria-describedby`, live regions and the protected send (ADR 0010) stay the same
* New pieces in `components/ui`: `Field` (label with `htmlFor`, help below, error with icon and text), classes `inputClass`, `selectClass` and `textareaClass` (52 px, 1.5 px gray border, 16 px), `FormMessage`, `Panel`, `PageHeader` and decorative icons
* Two new colors in the tokens: `danger` (`#991b1b`) and `success` (`#166534`), the same red 800 and green 800 that were already used, now with a name and with their pairs in the contrast test. An error or a save always carries an icon and words
* The check-in fields go in one column on narrow screens and in two from 768 px. The discomfort zones go in one column below 360 px, in two up to 1024 px and in three from there. Labels wrap onto lines, they are never cut
* "No bar (dumbbells or machine)" did not fit in a phone select. In the maxes the option now says "No bar" and the explanation goes as help below (`Maxes.noBar`, `Maxes.barHelp`). The log page keeps its text
* Rule: the other private pages adopt these pieces one at a time in the next steps. No new field styles are created

### Summary

* Shared pieces: `Field` takes a render prop and gives the control `id`, `aria-describedby` (help, error, extra ids, in that order) and `aria-invalid`. The scan tests treat a control inside a `Field` that spreads `{...control}` as labelled and described, and `ui.test.ts` checks the wiring itself
* `Panel` has no hover lift: private screens stay calm. The safety notice is a tint `Panel` that stays an `aside` with `aria-labelledby` as before, with an info icon and the same fixed text
* Maxes: current maxes are a list with the exercise on the left and the value plus the type as words on the right, each row opens the percent table. Register and estimate are cards. The unit select and the kg or lb conversion are unchanged. The estimate button is the secondary variant, the register button the primary one
* `Button` gained a `danger` variant (confirm removal) and passes `aria-label`, `aria-describedby` and `autoFocus` to a real button
* A native select cannot wrap its text. Very long exercise names can still be cut inside the closed select on a 360 px phone, the open list shows them whole
* Measured in Chrome headless on a temporary preview with fictitious data (deleted) at 375, 768, 1024, 1280 and 1440 px, in es and en: no horizontal scroll, one h1, every field at least 52 px, no text under 14 px, no cut select text, primary buttons royal

## Dashboard key data (issue 132)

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

### Details

* All the tabs speak the same page language: header, sections with the title over the background, one main card at most and a single filled button per screen. This delivery creates the shared pieces and uses them first in Today and Progress (only the new sections, the rest of Progress stays in issue 134)
* Pieces in `apps/web/src/components/ui`: `Page` (the `main`, 1040 px wide and vertical rhythm), `PageHeader` (title, a line of context and an optional action), `Section` (h2 title over the background, gray help and a link), `Card` with three levels (`primary` navy, `secondary` surface with a thin border, `quiet` lines only), `StatusChip` (icon, word and shape), `TextLink` (44 px underlined link) and `BlockError` (error state of a block)
* Today: main card with the workout, which carries the only filled button. Start, Continue when there is an open log of that session, or Continue the open workout when the open one is another (it says so in words, never two start buttons). Then What is left to do, the week strip and three key data
* The maxes and the weight chart leave Today and move to Progress, by decision of the owner. The weight follows the preference of hiding it (ADR 0017): hidden, it is neither queried nor drawn, in either of the two tabs
* Each block has its own empty state and error state. A block that fails says so with an icon and words and a link to retry, the rest of the screen keeps working. Only the profile stops the page, because without it we do not know whether the person hides the weight
* No migration, no new dependencies, no inline styles, no external fonts and no motion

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

### Details

* Second delivery of the tabs redesign, on the shared page base. The program list, the program page and a new session view change. No migration, no new dependencies, no inline styles, no external fonts and no motion
* List: the active program is the main card (name, week N of M, workouts done and next workout), drafts are quiet rows and finished ones are folded with a "Finished (N)" line inside a native `details`, closed by default and with no script. The only filled button is New program, in the header. Import from file is a text link. Creating a program has its own page (`/app/programs/new`) with the same form and the same action, so the list does not grow
* Segmented control: only the options that exist today are drawn (Programs). History (issue 152) and Exercises (issue 143) are added to the list of `routines-nav.tsx` in the PR that builds each one, so no dead links are left
* Program: header with name, status and data, an activation panel only on drafts (the rules of ADR 0015 do not change), week selector, a 7 day strip and ONE day at a time. The week and the day go in the address (`?week=3&day=2`), everything is drawn on the server. Context of the week: phase, label, note, running kilometers and core level. Remove still sits behind its confirmation and Finish stays on the active program
* Session (`/app/programs/[id]/sessions/[workoutId]`): numbered blocks, each in its card. A lift shows the prescription as a big number with `prescriptionParts` (the same number as Today). Free text lines (running, mobility, text only) carry a light blue fill, an icon and no figure. Equipment, bar and cue go as support text
* Start panel with three states according to `todayAction`, the same rules as Today: nothing open (Start), this one open (Continue) and another open (it says so in words and offers to Continue that one). Never two start buttons and a single filled button per screen
* Discarding an open log was NOT built in this delivery: there is no action to delete an open log (only `deleteSetAction` deletes sets and `finishWorkoutAction` closes it). The database already lets the owner delete it (the delete policy of `workout_logs`, the sets cascade), but it is a new destructive action and is decided apart. The light confirmation of the board stays pending until then. It was later done in issue 155 as `discardWorkoutAction`
* Each block has its empty state and its error state with a trace on the server (`lib/block-trace.ts`, only block and code). The body weight does not appear on these screens, so the preference of hiding it has nothing to hide. The loads follow the fail closed rule: if the profile cannot be read no load and no bar weight is shown, never a value in kilograms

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

* Rule: the user facing word is "routine" (in Spanish "rutina"), "program" is the word of the code, the database and the routes (`/programs`). No message in `messages/es.json`, `messages/en.json` or `packages/shared` says "programa" or "program" for that thing

## Progress dashboard (issue 134, tabs redesign, proposal E)

### Details

* Progress goes from a list to a dashboard: four summary cards, the weight with a period, workouts per week, maxes and a small chart per exercise. No migration, no dependencies, no inline styles, no motion
* Exception approved by the owner, only for the big weight chart of Progress: a `tint` fill under the line and figures on the vertical axis. The rule of "Dashboard key data" (no color area, no axes with figures) stays for any other weight chart. There is still no goal line, arrows, differences, percentages or judgment colors, and the line joins the records with straight segments, with no smoothing
* Periods 1 month (30 days), 3 months (90, the default), 6 months (180) and 1 year (365), as links with `?period=` validated against a fixed list, with no JavaScript. Up to 800 rows of the period are read, from the most recent to the oldest, and a notice appears if it was cut. The long periods are accepted
* Summary cards colored by position (royal blue, navy, sky blue, light blue), never by value. With the weight hidden or the profile unreadable the weight card is not drawn and not queried
* Each block has its own empty, few points and error states, with `lib/block-trace.ts`. An unreadable profile hides weight, loads and maxes (no kilos by default). The maxes are shown without the word "record" and without points
* Left open in issue 134: the chart per exercise with months for the maxes, and the sleep and effort of the check-in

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

### Summary

* Today becomes a grid: one column on a phone, two from 768 px (workout on top, to do and week side by side, key data) and twelve from 1180 px (workout 7, to do and week 5, key data below)
* Same blocks, copy, data and states. "Still to do" becomes a secondary card so the column lines up
* The DOM order does not change and is also the visual order: workout, to do, week, key data. Difference from the board: there the week comes before to do; here to do is above or on the left so keyboard and screen reader order match what is seen. Cards are not stretched, only top aligned
* One new breakpoint as a token, `--breakpoint-wide: 1180px`, so its variant sorts after `md:`

## Today shows exercise groups (issue 132)

### Summary

* The card of today's workout shows the groups of exercises done back to back (superset, triset, circuit, ADR 0022): the same `GroupCard` with the letter, the name, the rounds and the rest, and each exercise with its number (A1, A2). A group with a null rest does not say rest
* A group is never cut: the card lists up to 3 lines, but a group that fits what is left goes in whole, one that does not fit stops the list (the first one always goes in) and "And N more lines" counts the rest. Documented exception: a first group bigger than the budget (a circuit of up to 10 lines) is listed whole, so the card can list more than 3 lines. The summary line of the card adds "N groups done back to back" when there are any
* Blocks are arranged one at a time, because the letter names a group only inside its block. The pure function is `lib/today-entries.ts` and it uses `arrangeGroups` and `groupOf` from `packages/shared`
* Still to do already had the check-in of today and the weekly weight reminder (hideable, fails closed), so this delivery does not change them. No migration: only the four group columns of the planned week are read, under the same RLS rules
* Only what is prescribed is shown. What was performed stays in the log
* Today is no longer "not changed" as ADR 0022 said for phase 2: it is the one place of the home screen that now draws a group
* Measured in Chrome at 320, 375, 768, 1024 and 1280 px in Spanish and English with made up data in four states (superset with a plain line, circuit with long names, triset with no rest, no groups): no horizontal scroll, no text under 14 px, contrast 4.5 to 1 or more, targets of 44 px or more, no overlapping text, one filled button, no request to another host

## Exercise library screen (issue 143)

### Summary

* Exercises is the second option of Routines (`/app/programs/exercises`, detail at `/[id]`, `/new` and `/[id]/edit`). It lives under `/app/programs`, so Routines stays active with no navigation change. The segmented control now shows "My routines" and "Exercises"
* The list searches by name in es and en, ignoring case and accents, on the server with `q` (80 characters at most, no control characters). The text never enters a query: a bounded batch (1000) is read with the origin, category and equipment filters (whitelists) and compared in code. If the read reaches the limit the screen says so. Pages of 20, `page` validated
* One quiet chip, "Own". One filled button per screen: "New exercise" on the list and the save button on the forms. Edit and Delete are outlines, Delete uses a `details` with no client JavaScript
* Own exercises: create, edit es and en names, description, category and equipment, and delete. All through server actions with zod, POST, `created_by` and `is_public = false` in every query on top of RLS (`exercises_*` and `exercise_translations_write` of migration 0001). The slug comes from the name with the importer rule, avoids every visible slug and retries if another request took it first. The slug does not change on rename
* Delete: the foreign keys of routine lines (`workout_exercises`) and maxes (`one_rep_maxes`) are `ON DELETE CASCADE`, so the database would silently remove those rows. The app is stricter: a line, a logged set, a max or a prescription kept by a workout (`workout_log_prescriptions`, its `exercise_id` has no foreign key) blocks the delete, with the same count on the detail page and in the action. Sets are also protected by the database (`NO ACTION`). Accepted limit: a line added in another tab between the count and the delete would go with the exercise. Closing it needs an atomic Postgres function, follow up in #162. Merging into a public exercise: #163
* Muscle filter (`muscle`, whitelist of `exerciseMuscleIds`, applied in code like the search) and, on the detail, the "See my history" link when there are logged sets. The muscles of a row show from 640 px and always for screen readers (`sr-only`)
* No migration. Left out: merging an own exercise into a public one (moving lines without losing history), animated figures (issue 48), aliases, editing the muscles of an own exercise, the detail panel beside the list and the "how to" steps of the board

## Check-in tab (issue 135)

### Summary

* The Check-in tab uses the page anatomy: a header with the status of the day beside the title, five blocks (Sleep, How you feel, Discomfort, Notes and the Weight in its own form), a read only 7 day strip with icon and word, and one filled button, Save check-in
* Refined from the board for the prominence of the notice: on a phone and a tablet the "When to stop" notice sits right under the header, as in the old page, and from 1280 px it lives in a sticky right column with the day picker and the strip. The board put it at the end. The weight stays after Notes because it is a separate form with its own action
* The day picker becomes a compact `details` near the top, before the long form, with the GET form and its validation unchanged
* Save bar: sticky above the bottom navigation below 1024 px and at least 32 rem tall, static on a desktop and on short heights (also at 200 percent zoom). One CSS variable sets the room of the bar for the scroll padding and for the scroll margin of the strong discomfort notice, which shows in a live region and is scrolled into view when it appears. Keyboard focus never ends under the bar
* Pending: a check on a real phone (iOS Safari and Android Chrome, with the keyboard open and at 200 percent) by the owner

## History and the finished workout (issue 152, proposal F)

### Details

* History is the third option of Routines (`/app/programs/history`, the order is My routines, Exercises, History) and hangs from `/app/programs`, so Routines stays active. The segmented control goes to three options and uses compact spacing to fit in 375 px
* List of finished workouts (`ended_at` not null, the `user_id` of the person and RLS underneath), from the most recent to the oldest, grouped by month. Each row is a whole link with date, title, routine and week, "N of M sets" as text and the duration. No percentage, no completed mark, no points and no comparisons
* Month and Routine filters as native `details` with links and the parameters `mes` (YYYY-MM), `rutina` (uuid of an own routine) and `pagina` (integer). Allow lists and strict formats, the first value of an array or repeated parameter, and anything unknown goes back to the default. Pages of 20 with outlined Previous and Next, and the month continues across pages
* No filled button in the list. Each block fails alone (row of the open one, filters, list, sets of the page) with icon, words and a link, and a trace on the server with `traceBlock` (block and code)
* Detail of the finished workout redesigned: Prescribed (the saved copy, `workout_log_prescriptions`) next to Performed (the sets as they were recorded), numbered blocks, free text lines with no sets, note of the day and variants. An open workout keeps the log page unchanged
* No migration and no new dependencies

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

### Details

* Progress adds two read only blocks, with no migration and without touching any database: Maxes by month and Sleep and effort. They read tables that already exist under RLS (`one_rep_maxes`, `daily_check_ins`), always with the `user_id` filter of the own person
* Maxes by month: one card per exercise (the 6 with the most recent max) with the current max, its date and its type (tested, estimated or typed by hand) as text, a small line of the last 12 months and the same values written below. Corrections are respected: a replaced row appears neither in the months nor as the current max. Each month shows the last max measured in that month, months without a max are not invented. With fewer than two months there is no line, only the text. Without maxes the section is not drawn, the Maxes block above already explains how to record the first one
* Sleep and effort of the check-in, only for the own person: hours of sleep and effort of the session, each with its line and its scale, the latest value with its date, the range as text and a table with all the values (also the sleep quality, as "4 of 5"). With fewer than two days with data nothing is drawn, only a line that says it is missing. No words of judgment, no goals, no medical language, no points and no records
* Own period selector for sleep (`?sleep=1m|3m|6m|1y`, default 3 months), as links that work without JavaScript and that keep the weight period (`?period=`) and the other way around. The weight keeps its usual links when the sleep period is the default
* Where the loads per exercise live (the open question in the comments of the issue): in Progress. The section "Loads per exercise" with a small card per exercise (delivered in PR 160) is the final place, and each card links to the exercise page (`/app/progress/[exerciseId]`) with the full detail. They do not come back to Today, the approved board of Today does not include them. The Today panel stays as it is
* Fail closed: without a readable profile there is no unit and no day of the person, so no maxes, sleep or effort are read or drawn. With the weight hidden (ADR 0017) the weight is not queried, and the sleep does not depend on that preference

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

## Addendum 2026-11-29: one filled button in the open workout (issue 326)

* The forms of the planned exercises are open and show their Save button. The form outside the routine is folded. A free text line outside a group keeps its form behind a link
* The filled button is the one of the next set in reading order: the current line of a group, or a plain line with planned sets left. Before, a plain line was never filled
* With no planned set left, and in a free workout, the filled one belongs to the free exercise form. Every other Save, Finish and Discard stay outlined
* This replaces the "Open workout" line of the section "One filled button per screen". The owner approved the design of this screen

## Addendum 2026-11-29: finishing from the top and from Today (issue 327)

* The open workout offers Finish in its header, under a line with "In progress" and the sets logged, and again at the bottom. Today offers it under Continue, only for the open session of the card
* Every Finish button is outlined, so the page and Today keep their one filled button. Finishing asks first in a modal dialog, where "Yes, finish" is filled. The dialog is its own surface
* The status chip of Today now counts the sets of the open workout. It is the only performed data added to the card, apart from the list of prescribed lines, which does not change
* The sentence with the exercises that have sets stays as it was. The owner approved the design of these screens

## Addendum 2026-12-26: Today in proposal B, Focus, and motion on Today (issue 160)

* Status: accepted on 2026-12-26 by the owner, who merged PR 182. The layout of Today (PR 184) and the motion (PR 185) follow it. The owner chose proposal B after comparing three mockups (A polish, B focus, C data) on a phone
* Order of work: this ADR, then one PR for the layout of Today, then one PR for the motion. Each one repeats the layout shift measure of issue 160 on mobile and desktop and runs the worst case data check in es and en
* This addendum amends "Motion policy", the line "None of them has a hover lift or a transition", and the reading of the lines that say the app stays still: "The screens of the app stay still" in the Summary, "Calm, no motion" in Next steps and "No motion on these screens" in the access screens. They read with the two exceptions below. The rule of what may move does not change: only `translate`, `scale` and `opacity`

### Today in proposal B

* Same blocks, copy, data, states and DOM order as "Today grid" (workout, still to do, week, key data), and the same breakpoints. Only the hierarchy inside the blocks changes
* Workout card, level `primary`: it keeps its 28 px radius, its lines and its rules (up to 3 lines, a group is never cut, "And N more lines"). The title of this card, not the page `h1`, is 40 px from 400 px of viewport width and 32 px below it. Those sizes and the 400 px breakpoint become named tokens in the layout PR, where `design-tokens.test.ts`, which pins 30, 36 and 40 for `PageHeader`, is updated. The title wraps, balances and never clips, and long names are a case of the worst case check. The lines read as a plain list with a small sky marker. Only what is prescribed is shown
* The only filled button of the screen stays in this card (Start, Continue, Continue the open workout, or none), full width on a phone, exactly as `todayAction` decides it today
* Still to do keeps its name and its copy. It becomes compact rows: a `secondary` surface, a 1 px border, a 16 px radius (the only new radius), the title, one line of gray help and the action as a 44 px `TextLink` at the right. The status chip stays in each row, with its icon, word and shape, because states never rely on colour alone. The mockup left the chip out only for space, and the owner can ask for it to go
* The week is a progress bar plus seven day marks. The bar has `role="progressbar"` with its value and maximum, and an accessible name through `aria-labelledby` that points to the sentence of today ("N of M training days done"), so a screen reader does not announce the figure twice. Each mark has the day letter and an accessible name with its state. Done is a filled royal dot, today a navy ring and the rest hollow, so colour is never the only signal. The width of the bar comes from a fixed set of width classes, never from a `style` attribute (ADR 0008)
* The key data block stays where it is, below the week. The mockup left it out to keep the focus, and this addendum does not change it
* 24 px between blocks on a phone. The weight keeps the preference of hiding it (ADR 0017). What was prescribed and what was performed stay separate and labelled
* No migration, no new dependency, no inline style and no external font

### Motion on Today and the press of buttons

This amends "Motion policy" (motion only on the public home page) and the line "None of them has a hover lift or a transition". Only these two movements are allowed in the app:

* Press of `Button`: the individual property `scale: 0.97` while it is pressed, 100 ms, ease out. `Button` is a shared piece, so it applies on every screen, including the submit buttons of forms and of the open workout, which is the one exception to "no motion on forms". It does not apply to a disabled or `aria-disabled` button. A button of 44 px shrinks to about 42.7 px while it is held, which is momentary and does not count against the 44 px target. The colour change on hover stays as it is
* Fill of the week bar on Today: once for each load of the page, the individual property `scale` from `0 1` to the value of the bar, `transform-origin: left`, 400 ms, `cubic-bezier(0.23, 1, 0.32, 1)`. The track of the bar, the sentence of the week and the day marks are visible from the first frame, the fill only reinforces what the sentence already says, and with reduced motion the bar is simply full
* Everything else stays still: no entrance animation on sections or cards, no hover lift, nothing that loops, no motion on charts or on forms, apart from the press of the submit button, and no animation library. Cards keep "no transition"
* Rules: only `translate`, `scale` and `opacity`, the rule that already stands in "Motion policy", in `docs/accessibility.md` and in `design-tokens.test.ts`, which this addendum does not change. Always inside `@media (prefers-reduced-motion: no-preference)`, and the global rule of `globals.css` for `reduce` stays as a second net. No motion hides or delays a warning, and none mixes prescribed with performed data. The layout shift of Today must stay at 0, which is why nothing moves layout
* Left out on purpose: collapsing the check-in row after it is saved. The check-in form saves in place on its own page and Today is drawn again by the server on arrival, so there is no row to collapse. It would need view transitions, a later decision
* A class scan test, like the one of `design-tokens.test.ts`, checks that motion classes appear only in the allowed places and always inside the no-preference guard

## Addendum 2026-12-27: Today on desktop (issue 200)

* Status: proposed. The owner approves it by merging this PR, and nothing is built before that. It follows the addendum of 2026-12-26: proposal B was drawn and built for a phone, and the desktop kept the grid of "Today grid" with the new block contents. A side by side mockup, with invented data, is in the owner only artifact "Hoy en escritorio: ahora y propuesta"
* What does not change: the blocks, copy, data, DOM order (workout, still to do, week, key data), the breakpoints (768 and 1180 px), the 7 and 5 columns from 1180 px, the one filled button, the motion rules and every size under 768 px
* Week, from 768 px: the progress bar, the seven marks and the sentence sit inside a `secondary` card (1 px border, 24 px radius, the padding of the card), so the right column has the same weight as the rows of "Still to do". The title and the sentence of the week stay above the card, on the background, and the bar keeps its `aria-labelledby`. Below 768 px it stays bare, as in the addendum of 2026-12-26
* Key data, from 768 px: one `secondary` card with the three facts in three columns split by 1 px vertical hairlines, instead of three cards that stretch to the same height and leave empty space in the shortest. Each fact keeps its label, value, line of context and links, and still fails on its own. A person who hides their weight (ADR 0017) gets two columns. Below 768 px they stay three separate cards
* Left out on purpose: giving the workout card 8 columns. The right column would be about 290 px wide at 1280 px and the rows of "Still to do" (title, chip, help line and a 44 px link) would be squeezed. It can be revisited if those rows change
* No new radius, color, token, text, migration or dependency. Layout shift of Today must stay at 0, measured at 768, 1024 and 1280 px, and the worst case data check runs in es and en. The class scan tests of `design-tokens.test.ts` stay as they are

## Addendum 2026-12-27: public home page, photos and bands (issue 203)

* Status: accepted and built in three steps (hero and bands, phone and comparison, items and closing). The owner approves it by merging this PR, and nothing is built before that. Proposal D of the owner only artifact "Página de inicio: tres propuestas", with the phone of proposal A and the comparison of proposal B. The owner chose it after looking at two outside references (a coffee shop order page and a real estate agent site) for the feel of large photos and large short phrases. No third party code, image or text is copied
* Goal: the page must say in three seconds what the platform is, show the app and not only describe it, and look more modern. Today it is mostly text in cards
* Structure, top to bottom: header (name, locale switcher, login), hero with one gym photo at full width and the headline over it, a band with a short phrase, a full width photo, a band, the prescribed and performed comparison, a full width photo, a band, three plain items (check-in, max and charts, your data), a band, the final call to action, the existing footer notices. The three anchor buttons and the sky marquee of issue 168 are removed, the bands replace them
* Hero: the headline "Train with a plan. Write down what you do." (es "Entrena con un plan. Anota lo que haces.") over the photo, a lead of one sentence, and the one filled button (sign up). The login stays a quiet link in the header. This amends "no text over them" of the addendum of issue 168 for the hero only: the text sits on a gradient of navy, from 95% opaque at the bottom to transparent, and the contrast of the headline and the lead is measured on the worst pixel of the photo with the real file, at 320, 768 and 1440 px. If it fails 4.5:1 for the lead or 3:1 for the headline, the gradient grows, the photo does not move
* Photos: only the six own photos of issue 168, same files, widths and credits (`docs/image-credits.md`), plain `img` with width, height, `srcSet`, `sizes`, lazy loading except the hero, and alt text in es and en. Full width photos have a fixed height (clamp from 260 to 520 px) with `object-fit: cover`, so the layout shift stays 0. No text over any other photo. The hero photo is the only one loaded with priority
* Bands: a short phrase in Space Grotesk 700, `text-balance`, size clamp from 32 to 72 px, letter spacing -0.03em, sentence case, on navy or royal, white text. They are static. Each band phrase is a real `h2` and says something that exists today
* Phone: a drawing in HTML and CSS of the Today screen with invented data (a workout of three exercises, the week bar, the check-in row), inside a rounded frame, with `role="img"` and a label that says it is an example. It is not the real component and reads no data of any person. It uses the same tokens as the app, no new color
* Comparison: two cards side by side from 768 px, stacked below. Prescribed on navy (secondary tint), performed on surface. One exercise with invented numbers, labelled "Example" next to the title. It shows the rule "prescribed and performed are always separate" and does not claim any feature that does not exist. Prescribed and performed never share a card
* Type: the public home page stops using Playfair Display. Headings use Space Grotesk like the rest of the site, so the page no longer downloads a serif and the italic accent word of the headline is gone. The rules "serif only on the home page" and the test that guards it are removed in the build PR, and the font declaration leaves `page.tsx`
* Motion: none new. The marquee is removed, so the home page has no loop. The existing `rise` and `reveal` classes are removed if no longer used. Rules stay: only `translate`, `scale` and `opacity`, only inside `prefers-reduced-motion: no-preference`. A looping horizontal band was considered and left out
* What exists and what is soon: the page only claims what is built. AI weekly review and nutrition keep the badge Soon in one small row below the three items, or are left out if they do not fit
* Video: a short tutorial video was suggested. It is left for issue 204 and is not part of this change. It needs a decision on hosting, weight, captions, no autoplay and the CSP `media-src`
* Texts in es and en through next-intl, under `Home`. Old keys that are no longer used are deleted. Tests of the home page are updated: heading order, one filled button, 44 px targets, alt text on every photo, no `style=` attribute, contrast pairs of `design-tokens.test.ts`
* Measurement before and after, with the same harness as Today: layout shift 0 at 320, 390, 768, 1280 and 1440 px, no horizontal scroll, page weight (the six photos are lazy loaded, only the hero loads at once), Lighthouse accessibility and performance, es and en
* No migration, dependency, font or token added. One font family removed

## Addendum 2026-12-27: demo video on the home page (issue 204)

* Status: proposed. The owner approves it by merging this PR, and nothing is built before that. The video is not recorded yet: the script is in `docs/home-demo-script.md`. It follows the addendum of 2026-12-27 for the home page (issue 203), which left the video out on purpose
* Goal: show in about 40 seconds how a set is logged, how an exercise is added to an open workout and where the progress shows. The owner asked for it, next to the progress section
* Place: a new section right after the band "Your progress, in plain sight." and before the three items. The video sits in a phone shaped frame on one side, a short text and the transcript on the other. From 768 px two columns, below that the video first. The frame is the same drawing language as the phone of the steps section, no new radius or color
* Player: the native `<video controls>` element, no library and no script, so the page stays a server component. `preload="none"`, no `autoplay`, no `loop`, `playsinline`, a poster. The native controls give play and pause, a time bar, full screen and the captions menu, all reachable by keyboard, so the pause rule of WCAG 2.2.2 is met without custom code. A person with reduced motion or a slow connection downloads only the poster until they press play
* Captions and text alternative: a WebVTT track per language (`kind="captions"`, not `default`, the person turns it on), and a `<details>` with the full transcript under the video. No sound is recorded, so the captions describe what is shown
* Hosting: our own origin, in `apps/web/public/videos/home/`, never a third party player or CDN. The CSP of ADR 0008 does not need a change: `media-src` is not written, so media falls back to `default-src 'self'`. A test pins that, so a later change of the policy cannot block the video unnoticed. The proxy matcher gets the files too (`videos/home/` with `.mp4`, `.webm` and `.vtt`), because the photos of issue 168 never showed until the matcher let them through
* Files: one video per language, because the recording shows the app in that language (es and en). Each in MP4 (H.264, `yuv420p`, `faststart`) and WebM (VP9), 390 by 844 CSS pixels at twice the density, 24 frames per second, no audio track, no metadata (`-an -map_metadata -1`). Budget: 45 seconds at most, 1.5 MB per file at most, 3 MB per language at most. A poster in WebP, 60 KB at most, with width and height set so the layout shift stays at 0. A test checks the existence, the budget and the absence of metadata, like the one of the photos
* Data: recorded only on the test project (gym-QAE) with an invented account and invented routine, never on gym-dev and never with a real person's data. No screenshot, frame or caption shows an email, a real name or a real figure. The account and its history are described in the script and are deleted or reset after recording. The owner prepares the account, the agent never asks for or keeps a password
* Motion: the page adds none. The video is content that plays when a person asks for it. The recording avoids flashes (no more than three in a second, WCAG 2.3.1) and no fast scroll
* What the video must not claim: only what exists today. No AI review, no nutrition. If the app changes so much that the video lies, it is recorded again: the script lists the screens it depends on
* Left out on purpose: autoplay on scroll, a looping muted video, a hosted player, an audio narration, more than one video. They can be revisited with their own addendum
* Texts in es and en through next-intl under `Home.demo`. Measurement as for the page: layout shift 0 at 320, 390, 768, 1280 and 1440 px, no horizontal scroll, 44 px for every control (the native controls are checked on a phone), and the page weight with the video not played
* No migration, dependency, font or token added

## Addendum 2026-12-27: public home page, second round, tile mosaic and questions (issue 218)

* Status: proposed. The owner approves it by merging this PR, and nothing is built before that. The owner chose proposal A of the private artifact "Página de inicio, segunda ronda: tres propuestas" (an asymmetric mosaic, with the questions in a dark band). The idea comes from a portfolio page of a website builder (a large thin title, sections that alternate light and dark, tiles with a photo and a fragment of the interface, collapsible questions). Only the idea is taken, no code, image or text
* Goal: show more of the app in fewer words, and answer the three questions a new person asks before signing up. The page gets shorter in text and richer in pictures
* Structure: the three plain items and the two dashed Soon cards of issue 203 are replaced by one section, the mosaic. The band "Your data are yours." and its two cards stay. A new questions section goes after it and before the final call to action. Everything else stays as built (hero, steps and phone, comparison, progress band, demo video)
* Mosaic: a light section with a thin heading (Space Grotesk 300, size clamp from 34 to 64 px, letter spacing -0.02em) and six columns from 820 px. One large photo tile of four columns, and four tiles of two columns, below that one per row. Tiles: a photo (own photo of issue 168, not used elsewhere on the page), a fragment of Today on navy, a fragment of the progress chart on surface, a fragment of the check-in and body weight on tint, and one dashed tile "Soon" that names the AI weekly review and nutrition. Radius 28 like the primary card, no new radius, color or shadow
* Fragments: drawings in HTML and CSS and inline SVG with invented data, each one `role="img"` with a label that says it is an example, like the phone of issue 203. They are not the real components and read no data. The photo tile keeps its text on a navy gradient with the contrast measured on the worst pixel, as for the hero, and the photo has alt text in es and en
* Questions: three `<details>` with the native element, no script. "Who can use it?", "What happens with my data?", "Does it replace a professional?". Each summary has a 56 px minimum height, a plus and minus marker drawn in CSS, and a visible focus ring. The answers only say what is true today: a private pilot of five close people, data can be exported and erased from the account (the buttons exist), no diagnosis and no replacement for a coach, doctor or nutritionist. The access claim ("nobody else sees them without your permission") is checked against the row level security of the tables before it is written, and is reworded if it cannot be proven
* Band: the questions sit in a navy band with a heading on the left and the list on the right from 820 px, stacked below. It is a real `h2` followed by the `details` list
* The video stays out of the hero. The hero keeps one photo and one filled button
* Motion: none new. The `details` open without animation. Rules stay: only `translate`, `scale` and `opacity`, only inside `prefers-reduced-motion: no-preference`
* What exists and what is soon: only the Soon tile mentions what is not built, with the badge
* Texts in es and en through next-intl under `Home.mosaic` and `Home.faq`. Old keys of the three items and the two Soon cards are deleted. Tests: heading order, one filled button, 44 px targets, alt text and labels, no `style=` attribute, `details` count, contrast pairs of `design-tokens.test.ts`
* Measurement before and after, with the same harness: layout shift 0 at 320, 390, 768, 1280 and 1440 px, no horizontal scroll, page weight, es and en, and the keyboard path through the questions
* No migration, dependency, font or token added. One photo is added to the page, from the existing six
