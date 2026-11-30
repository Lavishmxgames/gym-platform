Español: [release-switch.es.md](release-switch.es.md)

# Release switch for nutrition

* The release switch is the environment variable `NUTRITION_ENABLED`
* It was made to keep the whole nutrition feature off until the health reviewer signs off. It is on in Production since 2026-11-30, see the gate below
* Decision: ADR 0029, addendum of the review of PR 220. Feature reference: [nutrition.md](nutrition.md)

## What it is

* A server only variable. It is never `NEXT_PUBLIC_`, so the browser cannot read it or change it
* Nutrition is on only when the value is exactly `true`
* A missing variable, an empty value and any other text are off. The value is not trimmed and the case is not folded, so `True` and `true ` are off
* The value is a flag and not a secret
* State today: `true` in Production only, since 2026-11-30. Preview does not set it, so nutrition is off there

## What it turns on or off

* Whole feature: the nutrition screens, the actions, the entry in the navigation, the block in My account and the menu block on Today
* It does not delete data. Rows already saved stay in the database
* It is separate from the preference of each person. With the switch on, each person still has nutrition off until they turn it on

## How the code reads it

* One function, `nutritionFeatureEnabled()` in `apps/web/src/lib/nutrition-switch.ts`. It returns `process.env.NUTRITION_ENABLED === "true"`
* Users of the function
  * `apps/web/src/app/[locale]/app/layout.tsx`: the fifth navigation entry
  * `apps/web/src/app/[locale]/app/account/page.tsx`: the nutrition block in My account
  * `apps/web/src/app/[locale]/app/page.tsx`: the menu block on Today
  * The pages under `apps/web/src/app/[locale]/app/nutrition/`: welcome, targets, log, foods (list, new, edit), menus (list, detail), import and saved data
  * The actions in `apps/web/src/app/actions/`: `nutrition.ts`, `nutrition-targets.ts`, `nutrition-foods.ts`, `nutrition-log.ts`, `nutrition-menus.ts` and `nutrition-import.ts`
* Order in every action: consent first, then the switch. The session and the preference come after
  * See "Server actions and the order of checks" in [nutrition.md](nutrition.md)

## What a person sees with it off

* No nutrition block in My account
* No nutrition entry in the navigation
* No menu block on Today
* Every nutrition page answers 404 for a signed in person with consent, including the page of saved data
  * A signed out person goes to the login first and a person without consent goes to the consent page first
* Every create, edit and activate action answers `feature_off` and touches nothing in the database
* Every delete action deletes nothing
* The account export is a database function and does not depend on the switch

## How to turn it on

1. Wait for the written sign off of the health reviewer, see the gate below
2. In Vercel, add `NUTRITION_ENABLED` for Production with the exact text `true`
3. Never use a `NEXT_PUBLIC_` name
4. Make a new deployment. The runbook asks for a redeploy
5. Sign in and check that My account shows the nutrition block and `/app/nutrition` opens
6. To turn it off, remove the variable and make a new deployment

* The runbook is in [runbooks.md](runbooks.md), section "Turn the release switch on"
* Each person still chooses to use nutrition. The preference is off by default
* Locally: set `NUTRITION_ENABLED=true` in `apps/web/.env.local`. The line is in `.env.example`, commented out
* Never commit the value of a `.env` file

## The gate

* The gate is the sign off of the health reviewer on the strings, issue 221
* The strings are in [nutrition-copy-review.md](nutrition-copy-review.md)
* The 8 open questions are decided (the owner reported the approval of the reviewer on 2026-11-27): no low kcal note, a water hide flag, macros hidden by default, hidden import rows must be shown first, one sentence for a future menu date, the menu of the day hidden with calories and macros hidden
* 2026-11-30: the owner reported that the reviewer approved every text, and the switch was turned on in Production before a written approval was filed. Later that day the owner reported having it in writing, kept in private and not in the repository. Its date, the date of the review and the profile of the reviewer are still to be recorded. The manual accessibility pass is not done, issue 221

## Removal plan

* The switch is removed when the whole checklist of issue 221 is done, not only the sign off of the copy
* Steps for the change that removes it
  1. Delete `apps/web/src/lib/nutrition-switch.ts` and every call to `nutritionFeatureEnabled()`
  2. Remove the `notFound()` guards of the pages and the imports that are no longer used
  3. Update the tests that set `NUTRITION_ENABLED`
  4. Delete the variable from `.env.example`, [environments.md](environments.md) and the runbook
  5. Update [nutrition.md](nutrition.md), [security.md](security.md), [threat-notes.md](threat-notes.md) and ADR 0029
  6. Update the rows of [README.md](README.md) and the release switch section of [architecture.md](architecture.md)
* After the removal, nutrition stays off for each person until they turn it on
