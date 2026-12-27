Español: [accessibility.es.md](accessibility.es.md)

# Accessibility

The app aims at WCAG 2.2 level AA. This page lists the rules in force and says which ones a test enforces.

* Design values: [design-tokens.md](design-tokens.md)
* Full contrast table: [ADR 0014](adr/0014-design-direction-stone-and-royal-blue.md), section Contrast table
* Decision record: [ADR 0014](adr/0014-design-direction-stone-and-royal-blue.md)

## What is enforced by tests

* `apps/web/src/a11y-scan.test.ts` reads every `.tsx` file in `apps/web/src` and checks the source text. It does not run a browser, so it trusts class names
* `apps/web/src/design-tokens.test.ts` reads the `@theme` block of `apps/web/src/app/globals.css`, computes WCAG contrast ratios and checks the base styles
* `apps/web/src/i18n/messages.test.ts` checks that the Spanish and English messages have the same keys, see [i18n.md](i18n.md)

## Touch targets

* Every `button`, `Link` and `summary` must carry `min-h-11` (44 px) or more. The scan test fails otherwise
* Every `input`, `select` and `textarea` must carry a minimum height of 44 px or more and `text-base`
* The shared field classes in `apps/web/src/components/ui/field.tsx` use `min-h-13` (52 px)
* A visually hidden `sr-only` radio is skipped by the scan test. Its label is the 44 px target, see `bar-selector.tsx`
* `scale-field.tsx` is not skipped. Its radio covers the whole chip and carries `min-h-11 min-w-11`
* The shared `Button`, `TextLink` and `BackLink` use `min-h-11`

## Text sizes

* Body text is `text-base` (16 px). Support text is `text-sm` (14 px), the minimum of the app
* Fields use `text-base`, so iOS Safari does not zoom the page on focus. The scan test enforces it
* The type scale is defined in `globals.css` and every size in it is 14 px or more. `design-tokens.test.ts` enforces it
* The same test fails when a listed new component uses `text-xs` or a pixel size below 14. The list of files is in the test
* Known gap: older screens still use `text-xs` (12 px) in 9 places in 3 files
  * `apps/web/src/components/history-variant.tsx` (7)
  * `apps/web/src/components/progress-chart.tsx` (1)
  * `apps/web/src/app/[locale]/app/progress/[exerciseId]/page.tsx` (1)
* Known gap: the axis labels of the chart in `progress-chart.tsx` are SVG text of 11 px

## Colour contrast

* Text needs 4.5 to 1. Large text, graphics and controls need 3 to 1
* `design-tokens.test.ts` lists every text and background pair the design uses and fails when one drops below its limit
* Pairs marked large use 3 to 1, for example the royal focus ring on the sky strip. The 4.5 to 1 pairs exclude them
* Ratios, as computed by the test, for the main pairs:
  * ink on stone 14.44, gray on stone 6.97, royal on stone 8.31
  * surface on royal 9.71, surface on navy 15.07, ink on sky 7.90
  * danger on stone 6.51, success on stone 5.59
  * ink on paper 18.42, gray on paper 8.89
* Field borders use `gray`: 6.97 on stone, 8.15 on surface and 8.89 on paper. The test requires 3 to 1 (WCAG 1.4.11)
* Light text never goes on `sky`. Surface on sky is 2.14, and the test checks that no listed pair puts any text colour except `ink` on `sky`
* `sky` on `royal` is 4.55 and is decoration only
* A second test reads class strings in the listed design components and checks every `bg-*` and `text-*` pair found in the same string and state for 4.5 to 1
* Meaning never rests on colour alone. Messages carry an icon and words, and `aria-current` marks the current item

## Focus

* `globals.css` sets `outline: 2px solid var(--focus-ring)` with a 2 px offset on `:focus-visible`
* It covers links, buttons, inputs, selects, textareas, `summary` and `[tabindex]`
* `--focus-ring` is royal. Inside a container with the class `on-dark` it is surface (15.07 to 1 on navy)
* The scan test fails on `outline-none`, `outline-0` and on any CSS outline reset except `main:focus`
* `main:focus` has no outline on purpose. The `main` element only receives focus from the skip link and is not a control
* The check-in save bar sticks above the bottom navigation on small screens
* `--save-bar-space`, `scroll-padding-bottom` and `scroll-margin-bottom` in `globals.css` keep a focused element clear of it

## Skip link, landmarks and language

* `apps/web/src/app/[locale]/layout.tsx` renders the skip link first in the body. It is visible on focus and points to `#main-content`. Its text is the key `Common.skipToContent`
* Every `main` in a page, error, not-found, loading or global-error file must have `id="main-content"`. The scan test enforces it
* `Page` and the access layout also set `tabIndex={-1}` so focus moves with the link
* `<html lang={locale}>` is set in the locale layout. The test checks it

## Forms

* Every visible `input`, `select` and `textarea` has a label: a wrapping `label`, `htmlFor`, `aria-label`, `aria-labelledby`, or the `Field` component. The scan test enforces it
* Every `input` and `textarea` sets `autoComplete`. Password fields use `current-password` or `new-password`, email fields use `email` or `username`
* Every `type="number"` field sets `inputMode` to `decimal` or `numeric`
* In files that use `useActionState`, text fields (not hidden and not date) must have `aria-describedby`, or be wired by `Field`
* An invalid field gets a `danger` border through `aria-[invalid=true]`, together with the words and the icon of the message
* The viewport never blocks zoom. The scan test fails on `maximumScale` and `userScalable`

## Live regions and alerts

* Saved and done messages use `role="status"`. Errors on a page use `role="alert"`
* The set form has one `aria-live="polite"` region
* These roles are a practice in the code. No test checks every message

## Tables and charts

* Every file with a `table` must use `<th scope="col">` or `<th scope="row">`. The scan test enforces it
* Images must have `alt`. The scan test enforces it
* The progress chart is an SVG with `role="img"`, a title (`aria-labelledby`) and a written summary (`aria-describedby`)

## Reduced motion

* `globals.css` has a `prefers-reduced-motion: reduce` rule that cuts animation and transition time and turns off smooth scrolling
* All motion lives inside `prefers-reduced-motion: no-preference`, and it only animates `opacity`, `translate` and `scale`. `design-tokens.test.ts` enforces both
* Motion exists on the public home page and, in the app, in two movements only (ADR 0014 addendum of 2026-12-26): the press of the shared `Button` (`scale` 0.97, 100 ms, never on a disabled or `aria-disabled` control) and the fill of the week bar on Today (`scale`, 400 ms, once for each load). Both sit behind `prefers-reduced-motion: no-preference`, and with reduced motion nothing moves and the bar is simply full. A class scan in `design-tokens.test.ts` fails if a moving class appears anywhere else. Cards in the app have no hover lift and no transition

## What no test covers

* Screen readers: NVDA, VoiceOver and TalkBack on login, a workout, the check-in and the progress chart
* Keyboard only use of every page, and scrolling of wide tables
* Zoom to 200 percent text and 400 percent in a real browser
* Forced colors and colour blindness filters
* A real phone: tap targets, number keyboard, no zoom on focus
* The page Next.js shows for an unknown path, because the repository has no `not-found.tsx`
* The export and erasure forms of the account (`account-data-forms.tsx`) were not checked with a screen reader
* Axe and Lighthouse are not part of the repository
