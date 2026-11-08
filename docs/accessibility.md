# Accessibility review

## Resumen

* Revision por lectura de codigo de todas las pantallas de `apps/web/src/app/[locale]` y de `apps/web/src/components`, contra una lista de control basada en WCAG 2.2 nivel AA
* Se corrigio lo estructural que no depende del diseno: enlace para saltar al contenido, puntos de referencia, anillo de foco, areas tactiles de 44 px, autocompletado, teclado numerico y conexion de mensajes con `aria-describedby`
* Lo que depende del sistema de diseno (issue #84: colores y tipografia) esta listado mas abajo para no rehacerlo
* En este entorno no se pudo usar un lector de pantalla real ni un navegador: todo lo de esta revision sale de leer el codigo y de calcular contrastes. Una persona debe hacer la revision manual de la ultima seccion antes del piloto
* Un test (`apps/web/src/a11y-scan.test.ts`) vigila lo estructural en cada pull request

## Scope and method

* Screens read: home, login, signup, forgot password, private home, programs, program detail, workout list, workout detail, progress, exercise progress, maxes, check-in, account, settings, error page
* Components read: all of `apps/web/src/components`, including the progress chart and the history tables
* Contrast was computed from the real Tailwind 4.3.4 theme (`oklch` values converted to sRGB, WCAG relative luminance), not estimated by eye
* Nothing was run in a browser and no screen reader was used, see the last section

## Checklist and findings

Status: fixed here, fine as it was, or design (waits for issue #84).

### Landmarks, headings, skip link, language

* Fixed: there was no skip link. `apps/web/src/app/[locale]/layout.tsx` now renders one first in the body, visible on focus, pointing to `#main-content`. Every `<main>` has that id and `tabIndex={-1}` so focus moves with it. Text in `Common.skipToContent`, es and en
* Fixed: three `<nav>` elements had no name (public home, private home, links at the end of a program). They now have `aria-label` (`navLabel` keys). The week navigation already had one
* Fine: one `<main>` and one `<h1>` per page, headings go down one level at a time (h1, h2, h3, h4 in the workout detail)
* Fine: `<html lang={locale}>` in the locale layout, for es and en
* Known gap: the generated `/_not-found` page is outside the locale layout, so it has no skip link and no locale. Check by hand, see the last section

### Focus order and focus ring

* Fine: no CSS or class removed the outline. A scan test now fails on `outline-none`, `outline-0` and any outline reset in `globals.css` except `main:focus`
* Fixed: the browser default ring was the only indicator, with low contrast on dark buttons. `apps/web/src/app/globals.css` now sets a 2 px ring with offset on `:focus-visible` for links, buttons, fields, `summary` and `[tabindex]`, colour in the variable `--focus-ring`
* Exception, on purpose: `main:focus` has no outline. It is a container that only receives focus from the skip link, not a control
* Fine: DOM order is visual order, there is no positive `tabindex`. The check-in form moves focus to the first field with an error, or to the status message
* Fine: the delete confirmation of a check-in puts focus on the cancel button, the safe choice

### Touch targets

* Fixed: buttons, links, `summary` and fields were 24 to 42 px tall (`py-2` on 14 to 16 px text, bare `underline` links, `px-2 py-1` selects, week links). All now carry `min-h-11` (44 px). Files: every page with links, `auth-form`, `account-forms`, `profile-form`, `program-form`, `max-forms`, `set-form`, `locale-switcher`, `error`, programs list, program detail, maxes
* Fixed: the delete button of a max had no height and no padding
* Scan test: every `button`, `Link` and `summary` and every field must carry `min-h-11` or more, constants such as `const field = "..."` are resolved

### Colour contrast (WCAG 1.4.3 text 4.5:1, 1.4.11 controls 3:1)

Computed ratios of the classes in use:

* `text-neutral-900` on white 17.93, `text-neutral-700` 10.37, `text-neutral-600` 7.81, `text-neutral-500` 4.74 (lowest text in use, passes, little margin)
* `text-neutral-600` on `bg-neutral-50` 7.49
* `text-red-700` on white 6.42 (computed from 8 bit rounded sRGB, about 6.47 unrounded, both pass), `text-red-800` 8.36, `text-green-800` 7.13
* white on `bg-neutral-900` 17.93. With `disabled:opacity-60` it falls to 4.67, and disabled controls are exempt anyway
* `text-amber-950` on `bg-amber-50` 14.47, `border-amber-600` on `bg-amber-50` 3.09 (passes as a UI border, barely)
* Chart: `stroke-blue-700` 6.83, `stroke-neutral-500` 4.74, `fill-neutral-700` 10.37. The grid `stroke-neutral-300` is 1.48 and is decorative, the values are written next to it
* Fixed: field borders were `border-neutral-300`, 1.48:1, below the 3:1 of 1.4.11. All controls now use `border-neutral-500`, 4.74:1. `border-neutral-200` stays on cards and dividers, it is decoration
* Fine: meaning never rests on colour alone. Errors and notices have words, the chart has a summary and a table, the selected week has `aria-current`

### Forms

* Fine: every visible field has a label, by wrapping `<label>` or by `htmlFor`. Hidden fields are the only ones without. A scan test enforces it
* Fixed: no `aria-describedby` or `aria-invalid` on auth, forgot password (had it), profile, program, set and max forms. The status region now has an `id` and each text or number field points to it, `aria-invalid` follows the error. Account and check-in forms were already right
* Fixed: no `autoComplete` on non identity fields. Now `autoComplete="off"` on weight, reps, RPE, date, program name and goal, notes and sleep hours. Identity fields keep `email`, `current-password`, `new-password` and `nickname`
* Fine: `inputMode` `decimal` or `numeric` on every `type="number"` field, `email` on email fields
* Fixed: fields inherited `text-sm` from the label, so inputs were 14 px and iOS Safari zooms the page on focus below 16 px. Fields now use `text-base`
* Fine: every form has a server action or `method="post"`, nothing can submit as GET before hydration. The existing scan test covers it
* Fine: validation is server side with `noValidate`, messages come back in a live region

### Live regions, dialogs and confirmations

* Fine: status messages live in `aria-live="polite"` containers that exist before the message appears, the check-in uses `role="status"` and a page level error uses `role="alert"`
* Fine: no modal dialogs. Confirmations are inline: check-in delete is a two step `role="group"` with a name, program delete is a `<details>` with its own confirm button. A native `<dialog>` is not needed
* Note: the `<details>` confirmations expose the name through `aria-label` on the `summary`. A screen reader user should confirm it reads well, see the last section

### Tables and charts

* Fine: data tables use `<th scope="col">` and `scope="row"`, wide ones scroll inside a `role="region"` with a name and `tabIndex={0}` so keyboard users can scroll. The percent table in maxes has row headers only, that is valid for a two column list
* Fine: the progress chart is an SVG with `role="img"`, a title, a written summary linked by `aria-describedby`, and the same data in a table. That is the text alternative
* No `<img>` exists in the app. A scan test fails on an image without `alt`

### Reduced motion, text resize, reflow

* Fine: the app has no animations or transitions. `globals.css` now has a `prefers-reduced-motion` guard so a future one starts safe
* Fine: the viewport does not block zoom, no `maximum-scale` or `user-scalable`. A scan test enforces it
* Fine: widths use `max-w-*` with `w-full`, no fixed pixel widths on layout. Text uses `rem` classes, so 200 percent text resize scales it
* Fixed: the private home navigation had seven links and a button in a row that did not wrap, it overflowed at 320 px. Navs now wrap (`flex-wrap`)
* Fixed: set and max forms used two or three fixed columns, which squeezed numeric fields at 320 px. They are one column below 420 px and `min-w-0` stops date fields from overflowing the grid
* Fine: the chart scales with its container (`viewBox`, `w-full`), tables scroll inside their region

## Export and erasure forms (issue 32)

* The export and the erasure of the account are on `/app/account`, in `apps/web/src/components/account-data-forms.tsx`. Both are forms with `method="post"` and the guarded submit (`use-guarded-submit.ts`): the button is disabled until the page is hydrated, so nothing is sent as a GET or before the handler exists
* Every field has a visible label, `min-h-11`, `text-base`, `autoComplete` and `aria-describedby` pointing at the status region. The status region exists before the message (`role="status"`, `aria-live="polite"`), so the progress, the errors and the result are announced
* The danger zone is a section with its own heading and a red border, and the meaning never rests on colour alone: the warning is text, and the button says "Delete my account forever"
* The phrase to type is shown in the label, in the language of the screen, and the hint says that letter case does not matter. The password field is never prefilled
* The page that follows an erasure (`/account-deleted`) has one `main`, a heading and a status message
* Not checked with a screen reader, add these two forms to the manual list below

## Depends on the design system (issue #84), do not redo now

* Update, ADR 0014: the Stone and royal blue palette, the focus ring colours, the link style and the fonts are decided. Contrast of every documented pair is tested in `apps/web/src/design-tokens.test.ts`. Two classes were changed for the new background: `text-red-700` to `text-red-800` and `text-neutral-500` to `text-neutral-600`. The rest of this list is still open
* Final palette: every ratio above must be recomputed with the new colours, text 4.5:1, controls and focus ring 3:1. The ring colour is the variable `--focus-ring`
* `border-neutral-500` on controls, `text-neutral-500` hints and `border-amber-600` are the thinnest margins today
* Type scale: `text-xs` (12 px) is used for hints, notes and table notes in about 30 places. Decide a minimum size and line height, 12 px passes WCAG but is small
* Heading sizes and weights, link style (all links are underlined today, keep a non colour cue)
* Look of the skip link, of the touch targets (today the 44 px is mostly padding, a design may make the visible control larger) and of the disabled state
* Chart colours in `apps/web/src/lib/chart-theme.ts`, keep 3:1 for lines and 4.5:1 for text
* Dark mode, none exists. A theme needs its own contrast pass and a matching `color-scheme`
* PWA theme and background colours and the icons, see `docs/pwa.md`

## Automated checks

* `apps/web/src/a11y-scan.test.ts` reads every `.tsx` file and fails on: a field without a label, a field without `autoComplete`, a number field without `inputMode`, a field below 44 px or below 16 px text, a button, link or `summary` below 44 px, a text field in an action form without `aria-describedby`, an image without `alt`, a removed focus outline, a `<main>` without the skip link target, a viewport that blocks zoom, a table without header cells
* It is a static scan of source text. It cannot see computed styles, so it trusts the class names
* Existing: the scan that every form has an action or a method, and the check that es and en have the same keys

## Not verified here, a person must do it by hand

* This environment had no browser and no screen reader. Nothing below was run
* Screen readers: NVDA with Firefox or Chrome on Windows, VoiceOver on iOS Safari and macOS, TalkBack on Android Chrome. Walk through login, starting a workout, saving a set, the check-in and the progress chart. Listen for the skip link, landmark names, the live region messages, the `summary` delete confirmations and the chart summary
* Keyboard only: tab through every page, check the focus ring is visible on every control and on dark buttons, check the skip link, check scrolling of the wide tables with the keyboard
* Zoom and reflow in a real browser: 200 percent text and 400 percent zoom (320 px wide) on every page, look for clipped text and horizontal scroll, especially the set form, maxes and the history tables
* Real phone: tap targets feel right, the number keyboard opens, iOS does not zoom on focus, the installed app looks right, see `docs/pwa.md`
* The `/_not-found` page: language, skip link and landmarks
* Automated tools as a second opinion: axe DevTools and Lighthouse on each page, with the understanding that they find about a third of the problems
* Colour: view the pages in forced colors and with a colour blindness filter, check the focus ring over every background
* Someone with a disability using the app in the pilot is worth more than any of the above, ask for feedback
