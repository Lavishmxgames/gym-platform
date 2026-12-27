Español: [design-tokens.es.md](design-tokens.es.md)

# Design tokens

The design tokens are defined once, in `apps/web/src/app/globals.css`. Components ask for a role first and for a colour name when no role fits.

* Decision record: [ADR 0014](adr/0014-design-direction-stone-and-royal-blue.md)
* Accessibility rules: [accessibility.md](accessibility.md)

## Palette

The `@theme` block of `globals.css` holds these values. Tailwind turns each `--color-*` into the utilities `bg-*`, `text-*` and `border-*`.

| Token | Value | Role |
| --- | --- | --- |
| `stone` | `#e5e4dc` | page background |
| `surface` | `#f6f5f0` | cards, light text on dark |
| `ink` | `#141414` | main text |
| `gray` | `#4a4a47` | support text, field borders |
| `royal` | `#0033a0` | actions, links, focus ring |
| `navy` | `#0a1b4d` | dark bands and the primary card |
| `sky` | `#8fa9e8` | accent and details, only dark text on it |
| `tint` | `#dce5f8` | light labels and tinted cards |
| `danger` | `#991b1b` | errors, always with an icon and words |
| `success` | `#166534` | saved messages, always with an icon and words |
| `paper` | `#ffffff` | the My account page and the account menu panel |

## Semantic aliases

These are in the `@theme inline` block and point to a palette token.

| Alias | Points to |
| --- | --- |
| `primary` | `royal` |
| `on-primary` | `surface` |
| `accent` | `sky` |
| `on-accent` | `ink` |
| `muted` | `gray` |
| `focus` | `royal` |

* `--focus-ring` starts as `focus`. The class `on-dark` sets it to `surface`

## Fonts

* `--font-sans`: Inter, for text. `--font-display`: Space Grotesk, for `h1` to `h4`. Both are loaded by `next/font` in the locale layout and hosted by the app
* `--font-display-serif`: Playfair Display, for the headings of the public home page only. The page declares it, so the app does not download it

## Type scale

* Text is `text-base` (16/24). Support text is `text-sm` (14/20), the minimum of the app
* Custom sizes, as size/line height in px:

| Utility | Size/line | Use |
| --- | --- | --- |
| `text-title` | 30/34 | page title |
| `text-title-md` | 36/40 | page title from 640 px |
| `text-title-lg` | 40/44 | page title from 1024 px |
| `text-session` | 32/36 | title of the workout card on Today, below 400 px |
| `text-session-lg` | 40/44 | title of the workout card on Today, from 400 px |
| `text-section` | 22/28 | section title |
| `text-card` | 18/24 | card title |
| `text-figure` | 26/28 | the prescription as a number |
| `text-row` | 17/22 | row name |

## Spacing, radius and breakpoints

* Spacing uses the 4 px scale of Tailwind, with these main steps: 4, 8, 12, 16, 24, 32, 40 and 56
* Other steps also appear, for example `p-5` and `gap-7` in `ui/page.tsx`
* The page column is `max-w-260` (1040 px), set in `apps/web/src/components/ui/page.tsx`
* Radius in `apps/web/src/components/ui/card.tsx`: 28 px for the primary card, 24 px for the secondary card
* Radius in `apps/web/src/components/ui/field.tsx`: 14 px for fields. Buttons are `rounded-full`
* One breakpoint is added: `wide` at 73.75rem, for the twelve column Today grid. A token keeps its variant after `md:`
* One breakpoint more: `compact` at 25rem (400 px), for the title of the workout card on Today (ADR 0014 addendum of 2026-12-26)
* Other breakpoints are the Tailwind defaults

## How the tests enforce it

* `apps/web/src/design-tokens.test.ts` reads the colours from the `@theme` block and keeps no second source for the ratios
* It also pins the palette with a `toEqual`, so a colour change must update the test on purpose
* It computes the WCAG ratio of every text and background pair in its `PAIRS` list: 4.5 to 1, or 3 to 1 for large text and graphics
* It checks the class strings of the listed design components for `bg-*` and `text-*` pairs in the same state
* It checks the type scale values, that every size is 14 px or more, and that listed components use no `text-xs`
* It checks the focus ring, the reduced motion rules and the field classes
* The ratios are in [ADR 0014](adr/0014-design-direction-stone-and-royal-blue.md), section Contrast table. The main ones are in [accessibility.md](accessibility.md)

## How to change a token safely

* Edit the value in the `@theme` block of `globals.css`. Do not copy a hex value into a component
* Run `pnpm --filter @gym/web test`. A pair under its limit fails with the pair named in the test title
* Update the `toEqual` of the palette in `design-tokens.test.ts`, and the `documented` ratio of a pair when it changes on purpose
* A new colour needs a name in the `Name` type and its pairs in `PAIRS`
* If you change `navy`, check `THEME_COLOR` in `apps/web/src/lib/pwa.ts`
* Then run `node scripts/generate-pwa-icons.mjs`, see [pwa.md](pwa.md)
* If the decision changes the direction, write a new ADR and update the table in this page

## Known gap

* The progress charts take their colours from `apps/web/src/lib/chart-theme.ts`, which uses Tailwind default classes such as `stroke-blue-700` and not these tokens
* `design-tokens.test.ts` does not cover them
