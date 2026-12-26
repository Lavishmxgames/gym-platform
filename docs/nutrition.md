Español: [nutrition.es.md](nutrition.es.md)

# Nutrition

* Nutrition is a food diary with targets and menus. It is optional and off by default
* The whole feature sits behind the release switch `NUTRITION_ENABLED`, see [release-switch.md](release-switch.md)
* The switch is on in Production since 2026-11-30 and off in Preview, see [release-switch.md](release-switch.md)
* The health reviewer approved the proposed options of the 8 open questions, as reported by the owner on 2026-11-27. They are DECIDED, see [nutrition-design-note.md](nutrition-design-note.md)
* That report is not a signature on paper. On 2026-11-30 the owner reported that the reviewer approved every text, and nutrition was turned on in Production. The owner reported having the approval in writing, kept in private and not in the repository, and its date is still to be recorded. The manual accessibility pass is not done, issue 221
* Decisions: ADR 0029 (safety and language) and ADR 0030 (data shape). Migrations 0038 to 0042. Umbrella issue 61
* The strings for the reviewer are in [nutrition-copy-review.md](nutrition-copy-review.md)

## Purpose and safety rules

* A person can note what they eat with only a name, for example "rice with beans". Numbers are optional
* Nutrition is off until the person turns it on on purpose. Turning it off keeps all the saved data
* Calories, macros and water can each be hidden on their own. A hidden value is not queried, not sent and not drawn
* The water flag is `hide_water`. Water is visible by default
* There is no calculator and no automatic suggestion. There is no external food database
* The screens use no streaks, points, "goal met", good or bad colours, "what is left", percentages or reminders
* A total and a target, when both are visible, are two separate facts. They are never compared
* A neutral notice points to professional help. The owner reported on 2026-11-30 that the reviewer approved the text
* Only the person sees their nutrition data. A coach or an admin has no access
* Prescribed data (targets and menus) and performed data (log and water) live in separate tables
* The preferences live in a table that only the owner can read, not in the profile row that a coach can read

## Rules in one place

| Topic | Rule | Where |
| --- | --- | --- |
| Default | Off. No row in `nutrition_preferences` means off | ADR 0029, 0030 |
| Hide | `hide_calories`, `hide_macros` and `hide_water`, separate. Macros start hidden at activation | ADR 0029 |
| Language | No streaks, points, goal met, good or bad colours, left to eat, percentages, reminders | ADR 0029 |
| Who sees | Only the person. No coach, no admin | ADR 0029 |
| Units | g, ml, kcal. The typed value, the unit and the canonical value are stored | ADR 0030 |
| Cups | A cup with no food is 240 ml. A cup of a food is a portion with its grams | ADR 0030 |
| Targets | Independent of any menu. History by `valid_from` | ADR 0030 |
| History | Values are copied at log time. `plan_item_id` is a plain uuid with no foreign key | ADR 0030 |
| Window | Today and 14 days back, `app.in_check_in_window` | ADR 0029, 0025 |
| Limits | Size and range CHECKs and caps in the database | ADR 0030, 0009 |

## Data shape

* Everything is owner only under row level security. There is no coach policy, no admin policy and nothing for anon
* Migration 0038 removes the `nutrition` scope from every coach link and adds a CHECK that forbids it
* Tables of migration 0038
  * `nutrition_preferences`: the four flags `nutrition_enabled`, `hide_calories`, `hide_macros` and `hide_water`
  * `nutrition_targets`: prescribed values per `valid_from`, with an optional `weekday` from 1 to 7. Source is `manual` or `import`. At most 500 rows per person
  * `foods`: own foods only, values per 100 g, all optional. At most 500 per person. The name is unique per person ignoring case
  * `food_portions`: the portions of a food, a label and grams. At most 20 per food
  * `food_logs`: the diary. At most 100 entries per person and day. It keeps the typed value and unit, the canonical grams or ml and the copied values
  * `water_logs`: one row per addition. At most 50 per person and day
* Tables of migration 0039
  * `meal_plans`: a menu with the status draft, active or finished. The database allows one active menu per person. At most 20 menus per person
  * `meal_plan_items`: the lines of a menu, by weekday and meal. At most 600 lines per menu
* Functions
  * `public.create_meal_plan(jsonb)`, migration 0039: creates a draft menu, with the foods the person chose to create. It never writes targets
  * `public.activate_meal_plan`, `public.finish_meal_plan` and `public.remove_meal_plan`, migration 0040. They carry the rules of ADR 0015
  * `public.update_food_with_portions(jsonb)`, migration 0041: saves a food and all its portions in one transaction
* The person can no longer change `status`, `starts_on` or `ends_on` of a menu with a direct UPDATE
* The ranges in the database are sanity ranges against typing mistakes. They are not health limits
* Audits, rehearsal and rollback of each migration are in its header. The tables are also described in [data-model.md](data-model.md)

## Screens and routes

* All routes are under `apps/web/src/app/[locale]/app/nutrition/`
* With the switch off, every route answers 404 for a signed in person with consent
  * A signed out person goes to the login first
  * A person without consent goes to the consent page first
* With nutrition off, the other routes send the person to the welcome screen

| Route | What it shows |
| --- | --- |
| `/app/nutrition` | Welcome screen while nutrition is off. With nutrition on it goes to the log. With an unreadable preference it shows a safe state |
| `/app/nutrition/log` | The log of one day, with the menu of the day and the water |
| `/app/nutrition/menus` | Drafts, the active menu and the finished menus |
| `/app/nutrition/menus/[id]` | One menu, with activate, finish and remove |
| `/app/nutrition/foods` | My foods, a list with a filter by name |
| `/app/nutrition/foods/new` | A new own food |
| `/app/nutrition/foods/[id]` | Edit one own food with its portions |
| `/app/nutrition/targets` | Manual targets |
| `/app/nutrition/import` | Import targets and a menu from a file |
| `/app/nutrition/saved-data` | Review and delete saved data, for a person with nutrition off |

* My account has a nutrition block. It is the only door to nutrition while it is off. It is not drawn when the switch is off
* The navigation has a fifth entry only when the switch is on and nutrition is on
* Turning nutrition on or off refreshes the layout, so the entry changes without a reload
* The section control of nutrition has four sections: log, menus, foods and targets
* The home page (Today) has an optional block with the menu of today, see "Menus"
* An unreadable preference is treated as off, with calories, macros and water hidden. For a hide flag, not knowing must hide

## Server actions and the order of checks

* The actions are in `apps/web/src/app/actions/`: `nutrition.ts`, `nutrition-targets.ts`, `nutrition-foods.ts`, `nutrition-log.ts`, `nutrition-menus.ts` and `nutrition-import.ts`
* Every action checks the consent first, then the release switch, then the session
  * Consent: a person without consent is refused
  * Release switch: with the switch off the action refuses and touches nothing
  * Session: the owner is always the session, never a form field
* After that the order of the later steps varies a little by action
  * Creating and editing need nutrition on. An unreadable preference refuses
  * `updateTargetAction` parses the target id before the session (`nutrition-targets.ts` line 175)
  * `saveImportedTargetsAction` checks the box "use these targets" between the switch and the session (`nutrition-import.ts` line 171)
* Turning nutrition on is a single action, `activateNutritionAction`. It does not read the preference first
* `saveNutritionPreferencesAction` never turns nutrition on. It reads the preference before the session
  * When nutrition was turned off somewhere else it writes nothing, answers `nutrition_off` and refreshes the layout, so the menu and the block of My account show it off
* The delete actions (menu, food, entry, water, target) follow the same order and then accept nutrition on or off. An unreadable preference deletes nothing
* With the switch off, a delete action deletes nothing
  * The delete actions for foods, entries, water and targets redirect to `/app`
  * `removeMenuAction` answers `feature_off`
* Failures are fixed codes. The screen turns them into translated sentences. The text of the database is never shown

## Hidden calories, macros and water

* The preferences are read first and fail closed
* A hidden value has no form field, is not named in the query and is not drawn
* A form never reads a hidden field, even when someone sends it
* When the person turns nutrition on, the question "do you want to see calories?" has No as the default
  * Calories follow the answer. Macros are always hidden at activation, also after a Yes, until the person turns them on in My account
  * Water is not written at activation. It stays visible unless the person hides it
  * Each of the three can be changed alone in My account
* Editing a food does not send a hidden value, and the function leaves it as it was
* On an entry that came from a food, a change of the amount recomputes all the copied values from the food, the hidden ones too
* The import keeps hidden numbers as written in the file and does not show them
* Water: with `hide_water` on, the log does not query `water_logs`, does not send it and does not draw the water block or its form. The targets form and list have no water field
* The menu of the day is hidden entirely when calories and macros are both hidden. It is not queried, not drawn on the log or on Today, and "Copy to the log" is refused

## Targets

* Targets are numbers of reference typed by the person: kcal, protein, carbs, fat and water in ml
* A group of targets starts on a day. It has an every day row and up to one row per weekday, 8 rows at most
* The start day goes from today up to today plus 366 days, in the time zone of the profile
* For a day, the newest group that has started applies. Inside it, the row of the weekday wins over the every day row. Groups are never merged
* A row that starts today or later can be edited. A past row cannot. A new group replaces it from a new day
* A row can be removed at any time
* Maximums: kcal 10000, protein 500, carbs 1500, fat 500, water 10000 ml
* There is no note for a very low kcal target. The reviewer decided to keep it off: the professional notice is the only message. The import preview follows the same decision
  * The slot stays in the code, switched off (`LOW_TARGET_NOTE_ENABLED` is false and `LOW_TARGET_KCAL_THRESHOLD` is null in `packages/shared/src/nutrition.ts`)

## Foods and portions

* My foods lists the own foods in alphabetical order. The filter runs in the browser, so what is typed does not leave the device
* A food has a name and optional values per 100 g: kcal up to 1000, protein, carbs and fat up to 100 each, and a sum of macros up to 105
* A food has up to 20 portions. A portion is a label and grams. Grams go above 0 up to 5000
* Editing a food with its portions is one call to `public.update_food_with_portions`. All is saved or nothing is saved. Portions keep their id
* The function answers `food_not_found` for the food of another person, exactly as for a missing id
* The history keeps a copy of the label and the grams, so editing or deleting a food does not change it
* Creating a food with portions still sends two statements. This is a known follow up

## Log and water

* The log of one day is `/app/nutrition/log?day=YYYY-MM-DD`. The address holds a date and never a nutrition value
* Entries are grouped by meal: breakfast, lunch, dinner and snack
* Today and the 14 days before it can be added to and edited. An older day is read only, and entries can still be removed
* An entry needs only a name. Amount, kcal and macros are optional
* The units are g, ml, oz, fl oz and cup. The entry shows the unit it was typed in
* With an own food, the name, the grams of the portion and the values per 100 g are copied when the entry is made. They arrive prefilled and can be edited
* The totals of kcal and macros appear only when visible. Each one adds only the entries that have that number
* There is no total of grams or milliliters of food. This is a safety decision of ADR 0030
* There is no target, remaining, percentage or bar on the log
* Water is a separate total. The amount is free, in ml, fl oz or cups of liquid, with no quick amount buttons
* With `hide_water` on, the whole water block is gone from the log and adding water is refused on the server

## Menus

* A menu starts as a draft. The rules are those of ADR 0015
  * One menu is active at a time. Activating a menu finishes the previous one in the same transaction
  * The start date goes from 14 days back to 90 days ahead, in the time zone of the profile. Programs have another window ([ADR 0034](adr/0034-program-start-window-follows-weeks.md))
  * A finished menu is never activated again
  * With a start date later than today, the previous menu still ends at once. The activation form says so in one sentence
  * A draft with no lines cannot be activated (`plan_empty`). A draft cannot be finished (`plan_not_active`)
* Opening a menu shows its lines by weekday and meal, with the amount as it was written. No screen edits the lines of a menu
* The menu of the day sits beside the log, as a read only region apart from the entries
  * A weekday line replaces only the every day lines of the same meal
  * "Copy to the log" adds a new entry with `plan_item_id` and leaves the menu as it was
  * It is not offered on a day outside the window of the log, before the start date or after the end date
* The block on Today shows the menu of today as plain lines with a link to the log. It shows no counts, no values and never reads the log
* With calories and macros both hidden, neither the log nor Today shows the menu of the day, not even names and amounts

## Import from a file

* The screen is `/app/nutrition/import`, with a link on the targets page
* The person picks a file or pastes text, reads a preview and only then saves
* The file is JSON or markdown with the same content. It is read in the browser as text and checked again on the server. It is not stored anywhere
* There is no assistant prompt. The screen asks the person not to paste health data into a third party tool
* The menu is always saved as a draft through `public.create_meal_plan`, in one call
* The targets are a separate step. The box "Use these targets from [date]" is off. The date is chosen in the preview, from today up to today plus 366 days
* The preview shows what the file says. It has no totals, no comparison with the targets and no percentages
* If calories, macros or water are hidden, those numbers are not shown in the preview. A notice says that some numbers are not shown
* A row of targets whose numbers are all hidden cannot be used. The box "Use these targets" is disabled with a neutral sentence, and the server refuses the step with `targets_hidden`. The row is shown again by turning off the matching flags in My account
* An error names the line of the file and a fixed sentence. It never repeats the text of the file
* The text of a file is data and is never run or sent to an assistant. Attack text is tested, see [prompt-injection.md](prompt-injection.md)

### How to write the file

1. Start with the title: `# Name of the menu` in markdown, or `"version": 1` and `"name"` in JSON
2. Targets, optional: one row per different day, `every day` or a weekday, with the numbers. The file has no date
3. Foods, optional: one row per food with values per 100 g and portions, for example `cup=90;jar=150`
4. Menu: a section `## Every day` and one per day that changes, with the meals `### Breakfast`, `### Lunch`, `### Dinner` and `### Snack`
5. Each line is `* Food | amount`. Amounts: `60 g`, `2 oz`, `250 ml`, `8 fl oz`, `1 cup`, `1.5 x cup`
   * `1 cup` is a cup of liquid and only for a line with no food
   * `1.5 x cup` is 1.5 of the portion called cup and only with a food
   * A line with no food starts with `text: ...`
   * Optional keys after the amount: `kcal`, `protein`, `carbs`, `fat` and `notes`
6. A number takes a comma or a dot as the decimal mark. `1,500` is refused as ambiguous
7. A key that the format does not know is an error

* The examples are made up: `docs/examples/nutrition-import.example.json` and `docs/examples/nutrition-import.example.md`
* A real plan or any personal health data never goes into the repository

### Limits

* File: 100 KB, 10000 lines, 8 levels of nesting, 4000 characters per markdown line, 60 table rows
* Content: 14 target rows, 200 foods, 10 portions per food, 8 days, 8 meals per day, 30 lines per meal, 600 lines in all
* Text: 1 to 120 characters. Line notes up to 200, menu note up to 500, portion label up to 60
* No control characters, no line or paragraph separators, no bidi controls, no names made of invisible spaces
* Per 100 g: kcal 0 to 1000, protein, carbs and fat 0 to 100, sum up to 105
* Per line: up to 5000 g or 5000 ml, kcal 0 to 8000, macros 0 to 1000

### Where the code is

* `packages/shared/src/nutrition-import.ts`, `nutrition-import-markdown.ts`, `nutrition-import-parse.ts` and `nutrition-import-plan.ts`
* `apps/web/src/app/actions/nutrition-import.ts`: the preview, the save of the menu and the use of the targets

## Saved data with nutrition off

* A person who turned nutrition off can delete what they saved
* In My account, while nutrition is off, the link "Review and delete saved data" opens `/app/nutrition/saved-data`
  * Exception to "a hidden water is not queried": this page lists the dates of saved water entries, with no amounts, because it is the route to delete them. Decision 8 of the reviewer keeps this list
* The page lists menus, own foods, entries, water and targets by name and date. Each has "Remove" with a question on the same line
* The reviewer decided to keep the list of names and dates as it is. The note that turning nutrition off keeps what was saved (`Nutrition.account.savedHelp`) was approved as written
* It shows no values and no totals. It cannot create or edit. It is not in the navigation
* It reads `id`, names and dates, with the columns named one by one
* Creating and editing still need nutrition on

## Export and erase

* The account export includes the nutrition data: `food_logs`, `nutrition_targets`, `food_portions`, `water_logs`, `nutrition_preferences`, `custom_foods` and `meal_plans` with their lines
* `packages/db/src/account-export.test.ts` checks that every one of these tables is in the export
* Every nutrition table has a foreign key with `ON DELETE CASCADE`, so erasing the account removes the rows without a change to `erase_my_account`
* More detail is in [account-export-erasure.md](account-export-erasure.md)

## Not done yet

* The date of the written approval of the health reviewer, and the manual accessibility pass (issue 221)
* Coach access. It needs its own ADR with narrower scopes and a column limited read
* Editing past targets. Only replacing from a new day is possible
* Editing the lines of a menu in the app. A menu enters through the import
* An atomic creation of a food with its portions. Editing is atomic, creating is not

## Tests

* The copy scan: `apps/web/src/i18n/nutrition-copy.test.ts`. It looks for forbidden words and requires every key in the review list. It does not replace the review
* Statements under real roles and policies, in `packages/db/src/`
  * `nutrition-log-statements.test.ts`, `nutrition-menu-statements.test.ts` and `nutrition-import-statements.test.ts`
  * `update-food-with-portions.test.ts`
* Menu functions: `packages/db/src/meal-plan-status.test.ts` and `meal-plans.test.ts`
