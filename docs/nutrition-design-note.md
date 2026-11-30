Español: [nutrition-design-note.es.md](nutrition-design-note.es.md)

# Nutrition design note

* This note records the design of nutrition as it is built, for issues 209 and 210
* The owner approved the design in writing on 2026-11-27. The approval covers the design only
* It does not cover the sign off of the full list of strings by the health reviewer. On 2026-11-30 the owner reported that the reviewer approved every text, and nutrition was turned on in Production. The owner reported having the approval in writing, kept in private and not in the repository, and its date is still to be recorded. The manual accessibility pass is not done, issue 221, see [release-switch.md](release-switch.md)
* The 8 open questions are DECIDED, on the basis of the approval of the health reviewer reported by the owner on 2026-11-27. It is not a sign off on paper
* Details live in [nutrition.md](nutrition.md), ADR 0029 (safety and language) and ADR 0030 (data shape)

## The design as built

### Screens

* Welcome: a short neutral screen with the professional help notice and one button to turn nutrition on
  * The question "do you want to see calories?" starts on No. Calories follow the answer. Macros are always hidden at activation, also after a Yes
* My account: the nutrition block is the only door while nutrition is off. When it is on, it holds four switches: nutrition, hide calories, hide macros, hide water
* Log: one day, by meal, with the menu of the day and the water. Today and 14 days back can be changed
* My foods: own foods with values per 100 g and portions
* Targets: manual reference numbers, with a group per start day
* Menus and import: they exist and are described in [nutrition.md](nutrition.md). They are not part of issues 209 and 210
* The navigation has a fifth entry only when the switch is on and the person has nutrition on

### Data

* Preferences: `nutrition_preferences`, owner only, with `nutrition_enabled`, `hide_calories`, `hide_macros` and `hide_water` (migration 0042)
* Prescribed data: `nutrition_targets`, with `valid_from` and an optional weekday. Targets are history, never edited in the past
* Performed data: `food_logs` and `water_logs`. They are separate tables from the prescribed data
* Own foods: `foods` and `food_portions`
* The log copies the name, the grams and the values at log time, so editing a food never changes the history

### Row level security and hiding

* Every nutrition table is owner only. There is no coach policy, no admin policy and nothing for anon
* Migration 0038 removes the `nutrition` scope from every coach link
* The owner comes from the session, never from a form field
* With no row, or a read error, nutrition is off and everything is hidden, water included. For a hide flag, not knowing must hide
* A hidden value is not named in the query, has no form field and is not drawn. This holds for the water too: with `hide_water` the log does not query `water_logs`
* A form never reads a hidden field, even when someone sends it

### Language rules, in short (ADR 0029)

* No streaks, points, "goal met", good or bad colours, "what is left", percentages or reminders
* No judgment words, no exclamation marks, no emoji, no dashes as punctuation
* A total and a target are two separate facts and are never compared
* A neutral notice points to professional help. The owner reported on 2026-11-30 that the health reviewer approved the text

## Acceptance criteria

* The audit reads the code and the tests of the repository at the commit of this note
* BUILT means a test proves it. MISSING means nothing proves it yet

### Issue 209

| Criterion | Status | Proof |
| --- | --- | --- |
| Design approved on the canvas | Approved by the owner on 2026-11-27. The tick on the issue is pending | This note |
| Nutrition off by default, no links, no queries | BUILT | `components/app-shell.test.ts` ("is drawn nowhere when nutrition is off"), `app/[locale]/app/layout.test.ts`, `nutrition-pages.test.ts` ("reads no nutrition table"), `lib/nutrition-preferences.test.ts` |
| Hide calories and macros on every screen | BUILT | `nutrition-pages.test.ts` (targets), `nutrition-log-pages.test.ts`, `nutrition-log-components.test.ts`, `nutrition-menu-components.test.ts`, `nutrition-import-components.test.ts`, `actions/nutrition.test.ts` |
| No judgment words or colours, tested with a copy scan | BUILT | `i18n/nutrition-copy.test.ts` and `i18n/nutrition-copy-scan.ts`, es and en, plus the scan of colours and drawings in the components |
| Accessible: labels, focus, 44 px, contrast | BUILT in code, no manual check | `a11y-scan.test.ts`, `design-tokens.test.ts`, `nutrition-components.test.ts`, `nutrition-menu-components.test.ts` |
| Tests, es and en | BUILT | The same files render both languages and compare the keys |
| Neutral line: a new group replaces the whole previous group | BUILT | `nutrition-pages.test.ts`, full sentence in es and en (added with this note) |

### Issue 210

| Criterion | Status | Proof |
| --- | --- | --- |
| Design approved on the canvas | Approved by the owner on 2026-11-27. The tick on the issue is pending | This note |
| Quick log with no numbers | BUILT | `actions/nutrition-log.test.ts` ("a quick entry that is only a name"), `nutrition-log-components.test.ts` |
| Value copy, tested when a food is edited | BUILT | `packages/db/src/nutrition-log-statements.test.ts` ("keeps the copied values of a log entry when the food is edited") |
| With calories hidden they are neither queried nor drawn | BUILT | `actions/nutrition-log.test.ts` ("names only the visible value columns"), `nutrition-log-pages.test.ts`, `nutrition-log-components.test.ts` |
| No judgment language or colour | BUILT | `i18n/nutrition-copy.test.ts` (section on the log, foods and water), `nutrition-log-components.test.ts` |
| Actions with zod, POST only, owner from the session | BUILT | `actions/nutrition-write-path.test.ts` (added with this note), `actions/nutrition-log.test.ts`, `actions/nutrition.test.ts` |
| Tests, es and en, accessibility | BUILT in code, no manual check | `nutrition-log-components.test.ts` (names of actions, 16 px fields with a label), `a11y-scan.test.ts` |

### What the audit could not prove

* A manual pass with a screen reader, a keyboard and a contrast tool on each nutrition screen has not been done
* The copy has the scan of the code. The owner reported on 2026-11-30 that the person with health knowledge approved it. The owner later reported having the approval in writing, kept in private, with its date still to be recorded

## Decisions (issue 221)

* These 8 questions are DECIDED. The basis is the approval of the health reviewer, reported by the owner on 2026-11-27, of the first option of each row of the brief
* It is not a sign off on paper. The approval of the full list of strings in [nutrition-copy-review.md](nutrition-copy-review.md) was reported by the owner on 2026-11-30. The owner later reported having it in writing, kept in private, with the date still to be recorded

| Decision | Status | In code |
| --- | --- | --- |
| 1. Note for a very low kcal target, also for the import preview | DECIDED: keep it off. The professional notice is the only message | `LOW_TARGET_NOTE_ENABLED` false and `LOW_TARGET_KCAL_THRESHOLD` null. No change |
| 2. A hide flag for water | DECIDED: add it, visible by default | `hide_water` (migration 0042), a switch in My account, a hidden water is not queried, not sent and not drawn, adding water is refused |
| 3. Hide macros by default | DECIDED: calories and macros both hidden until the person chooses to see each one | `activationFlags` in `packages/shared/src/nutrition.ts`: macros always hidden at activation |
| 4. Hidden rows in the import | DECIDED: the row must be shown before it can be used | `targetRowsHidden`: the box is disabled and the server refuses with `targets_hidden` |
| 5. Menu with a future date | DECIDED: one sentence that the previous menu ends at once | `Nutrition.menus.activation.replacesFuture` |
| 6. Menu of the day with calories and macros hidden | DECIDED: hide it entirely | `menuOfTheDayVisible`: not queried and not drawn on the log or on Today, copying a line is refused |
| 7. `Nutrition.account.savedHelp` | DECIDED: approved as it is | No change |
| 8. Saved data page with nutrition off | DECIDED: keep the list of names and dates | No change |

## Still open

| Item | Status | Today in code |
| --- | --- | --- |
| Review of the full list of strings in [nutrition-copy-review.md](nutrition-copy-review.md) | OPEN | Approval reported by the owner on 2026-11-30, in writing and kept in private, its date still to be recorded |
| Remove the `NUTRITION_ENABLED` switch | OPEN | Not before the whole list of issue 221 |
| Rehearse and apply migration 0042 | DONE | Applied on gym-QAE and gym-dev, see issue 221 |

## Out of scope

* Turning on, changing the default of or removing `NUTRITION_ENABLED`
* Any change to a merged migration
* Atomic creation of a food with its portions. Editing is atomic, creating sends two statements. It needs a new database function
* Editing past targets. Only a new group from a new day is possible
* Editing the lines of a menu in the app
* Coach access to nutrition. It needs its own ADR
