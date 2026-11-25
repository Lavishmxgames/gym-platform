# ADR 0019: Avatar menu in the top bar and one My account page

Español: [0019-account-menu-and-one-account-page.es.md](0019-account-menu-and-one-account-page.es.md)

* Status: accepted, merged on 2026-11-09 (PR #159). The repo does not show whether the owner reviewed the look on a real browser
* Date: 2026-11-09

## Summary

* My account leaves the sidebar and the bottom bar. It moves to an avatar menu in a new top bar: My account, Settings, Language and Sign out. The navigation keeps four entries: Today, Routines, Progress and Check-in
* The menu is a disclosure pattern (`details` and `summary`), not a `role="menu"`. It works without JavaScript. A small client component adds Escape (closes and returns the focus), closing on a tap outside, closing when the focus leaves and closing when the page changes. Sign out is a form with the existing action, never a link
* `/app/settings` and `/app/account` are now a single screen: `/app/account`. Settings lives in the Preferences card (anchor `#settings`). The old route redirects and keeps only the `saved=1` mark
* The page is white only on that route: the content column and the top bar use a new token, `paper` (`#FFFFFF`). The sidebar and the bottom bar stay navy. The token has its contrast pairs in `design-tokens.test.ts`
* A single filled button: Save changes, for Profile and Preferences together. Password, email, export and erase use outlined buttons. Erase lives in a separate zone with a dotted border
* There is no migration and no database change. The actions, validations and security rules for password, email, export (ADR 0011), erase, consent (ADR 0012) and hiding the weight (ADR 0017) do not change

## Context

* Issue 136, proposal E of the owner: the boards CuentaE, CuentaMovilE, MenuCuentaE and NavegacionE
* Owner decisions: the account entry moves to an avatar menu in the top bar, the page is white (option A: only the content column and the top bar), and account and settings are one screen
* ADR 0014 sets the page anatomy, the one filled button rule and the copy rule (the word is rutina)

## Decision

* Top bar: navy and 60 px on a phone (brand on the left, avatar with a chevron on the right, no name), light and 68 px from 1024 px (the current section on the left, the avatar with the name on the right). The shell reads the display name and the email only to draw the avatar, and authorizes nothing. A failed read shows a person icon
* Menu rows are 48 px, the two language links and Sign out are at least 44 px. The language links go to the same path in the other language with the locale aware `Link`, so they work without script. The current language has a check and `aria-current`, My account has `aria-current="page"` and a check: never colour alone
* White: the token `paper` is used for the account column, the cards, the top bar on that route and the menu panel. The column sets `data-surface`, and the top bar follows with a group variant. Ink, gray, royal, navy, danger and success on paper are in the contrast table of the test
* Security keeps the password and the email forms inside closed `details`, so the card stays short. A link `#change-email` opens the right one: the browser jumps to it and a small client component opens it when the browser does not
* The weight setting keeps its name and meaning, `hideWeight` on means the weight is hidden, label "No mostrar mi peso", drawn as a switch with a check in the knob
* Not built because the product does not have them: sign out on every device and the coach status line. Who can see your data is plain text that follows the privacy notice

## Consequences

* Easier: one place for account and settings, a navigation of four entries, language and sign out reachable from any page of the area
* Harder: the layout of `/app` now makes one read of the profile for the name of the avatar
* Open: the old `LocaleSwitcher` stays for the public pages that use another layout
* Open: coach status waits for its feature. Sign out on every device was built in issue 196, see ADR 0032
