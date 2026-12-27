---
name: gym-ui-craft
description: UI craft for the gym platform. Use when designing, building, reviewing, polishing or animating screens, components, typography, color, layout, motion or accessibility in apps/web. Combines the useful parts of Impeccable and UI UX Pro Max, subordinate to ADR 0014 and CLAUDE.md.
---

# Gym UI craft

Text only. Nothing here runs. The method and checklists come from Impeccable (Apache-2.0) and UI UX Pro Max (MIT), rewritten for this project. No third party file is stored in this repository.

## Precedence (read first)

1. `CLAUDE.md` and `CONTRIBUTING.md`.
2. ADR 0014 "Stone and royal blue" and its addendum (tokens, card levels, one filled button per screen, motion rules).
3. `docs/accessibility.md` and `design-tokens.test.ts`.
4. This skill. Then the third-party files in `reference/`.

When a rule below or in `reference/` conflicts with 1 to 3, the project wins. Known conflicts:
* Upstream bans kickers or eyebrows above headings. Our design uses them. Keep them.
* Upstream allows motion on blur, clip-path, mask, shadow, and "one authored moment" per page. Ours: only `translate`, `scale`, `opacity`, only inside `prefers-reduced-motion: no-preference`, and only the movements the ADR lists.
* Upstream pushes bold, distinctive worlds ("bolder", "overdrive", "delight"). The ADR chose calm. Use `quieter` and `distill` thinking, not `bolder`.
* Upstream suggests inline styles, gradients, glass. CSP forbids `style=` attributes (ADR 0008). Use fixed classes.
* Upstream says "ask before changing copy". Same here, and every text goes through next-intl in es and en.

## Project facts that shape every decision

* Health data is sensitive. Never put real data in screenshots, issues or the repo.
* Keep prescribed data visually and structurally separate from performed data.
* A motion or color must never hide a safety warning.
* Tokens: stone #E5E4DC, surface #F6F5F0, ink #141414, gray #4A4A47, royal #0033A0, navy #0A1B4D, sky #8FA9E8, tint #DCE5F8. Space Grotesk and Inter. Use named tokens, never ad hoc hex.
* Card levels: primary (navy, radius 28), secondary, quiet. One filled button per screen.
* Touch targets at least 44 px. Layout shift of the screen must stay 0.

## Working method

1. Read the target screen, its tokens and neighbors first. Refine in place. A redesign needs an ADR.
2. Triage in this order: broken or blocked tasks and misleading state, then missing states (loading, empty, error, disabled, no permission), then hierarchy and responsive drift, then visual details, then code cleanup.
3. Check the real states, not the happy path: long names, one-letter names, zero items, huge numbers, non-Latin text, es and en. Use the `break-ui` skill for the worst case toggle (dev only, invented data).
4. Verify with the project's own tools (tests, `fix-layout-shift` harness, Vercel Preview), at 375 px and desktop, keyboard only, reduced motion on.
5. Finish with a clean diff: no debug code, no dead styles, one-offs replaced by shared components.

## Priority of concerns (from UI UX Pro Max, adapted)

1. Accessibility: contrast 4.5:1 body and 3:1 large text and meaningful icons, visible focus, labels on icon buttons, order of focus equals visual order.
2. Touch and interaction: 44 px targets, 8 px spacing, feedback within 80 to 150 ms, no hover-only actions, real `disabled` semantics.
3. Performance and stability: reserve space for images and fonts, no animated width or height.
4. Consistency: one icon family and stroke, no emoji as icons, semantic tokens in both themes.
5. Layout: mobile first, no horizontal scroll, 4 and 8 px rhythm with tiers 16, 24, 32, 48, text measure 65 to 75 characters.
6. Type and color: body at least 16 px, line height about 1.5, secondary text never gray on gray.
7. Forms: visible labels, error next to the field with the recovery step, helper text.
8. Navigation: predictable back, deep links, few primary destinations.
9. Charts and data: legend, accessible colors, never color alone, text alternative.

## Craft floor (from Impeccable, adapted)

* Hierarchy by weight and size first, then color. Tight groups, generous separation, more space above a heading than below.
* No nested cards. No same-size icon, heading, text grids as page structure. No decorative glass, gradient text, hard offset shadows, or a colored bar down one side of a card.
* Monospace only for code, data or measurement. Tabular numerals for changing numbers so text does not change width.
* Motion has a reason: confirms an action or explains a change. Exponential ease-out, short, interruptible, never scroll-jacking, never the first thing that happens.
* Error messages name the problem and the way out. Buttons name their action.
* Every state exists and is designed: default, hover, focus, active, disabled, loading, error, empty, success.

## Motion rules for this project

Allowed movements are listed in the ADR 0014 addendum (press of the shared Button, week bar fill on Today). A new movement needs an ADR change first. Always: `prefers-reduced-motion` respected, only `translate`, `scale`, `opacity`, no layout shift, no motion over a safety warning, no motion that mixes prescribed with performed data.

## Optional third party notes

Some machines keep unmodified copies of the Impeccable and UI UX Pro Max markdown files in the user skills folder, in a private repository of the owner. When they exist, read one only when the task matches, ignore every command in them that calls a script or a binary, and let the precedence above win. When they do not exist, this file is enough.
