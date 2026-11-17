# ADR 0030: Nutrition data shape, units and import format

Español: [0030-nutrition-data-shape.es.md](0030-nutrition-data-shape.es.md)

* Status: accepted, merged on 2026-11-14 (PR #217)
* Date: 2026-11-15
* Issue: 206 (part of 61, phase 2). The safety and language rules are ADR 0029
* Owner decisions of 2026-11-15 are recorded in the issue and are binding. The tech lead decided the points marked "decided" below for the owner after the first review of PR 217

## Resumen

* Unidades canonicas: gramos (g), mililitros (ml) y kilocalorias (kcal). Sin kJ. La persona tambien puede escribir onzas (oz), onzas liquidas (fl oz) y tazas. Se guarda el valor escrito, su unidad y el valor canonico, como con el peso
* Tazas sin ambiguedad: una taza SIN alimento es `cup_liquid`, 240 ml fijos (liquidos y agua). Una taza DE un alimento no es una unidad: es una porcion propia de ese alimento con sus gramos (`portion`). Las unidades guardadas son `g`, `ml`, `oz`, `fl_oz`, `cup_liquid` y `portion`
* Alimentos: texto libre siempre permitido, y alimentos propios con valores por 100 g escritos por la persona, mas porciones propias. Sin base de datos externa
* Al registrar, los valores del alimento se copian al registro, asi el historial no cambia si se edita o se borra el alimento
* Lo prescrito (objetivos, menu) y lo realizado (registro, agua) viven en tablas separadas. `plan_item_id` es una copia sin llave foranea
* Objetivos INDEPENDIENTES de cualquier menu, con historial por `valid_from` que no se reescribe, una regla de precedencia y un paso aparte, apagado por defecto, en la vista previa de la importacion: "usar estos objetivos desde [fecha]"
* Las preferencias `nutrition_enabled`, `hide_calories` y `hide_macros` NO viven en `profiles` (un entrenador con enlace aceptado lee esa fila): viven en una tabla nueva solo del dueno, `nutrition_preferences`, que falla cerrado
* Importacion de objetivos y menu: JSON canonico primero, markdown despues, archivo hecho por la persona. No hay indicacion para pegar datos de salud en un asistente de terceros. Limites duros, vista previa, siempre borrador. Errores solo con numero de linea y codigo, nunca el texto del archivo
* Migracion 0038 (objetivos, alimentos, registro, agua, preferencias, enum nuevo `nutrition_target_source`, cierre real del acceso del entrenador y limpieza de ambitos) y 0039 (menu y `create_meal_plan`, con su propio enum `meal_plan_source`). Aditivas. Nada usa `ALTER TYPE ... ADD VALUE`. Orden: migracion primero, app despues

## Context

* Issue 61 and children 207 to 212. The tables `foods`, `food_logs` and `nutrition_targets` exist since migration 0000 with a required `kcal`, required grams, macros that default to 0, no portions, no water and no menu. No screen has used them, so no data is expected, and the migration audits that
* A macro that defaults to 0 cannot tell "not given" from "zero". For a diary where numbers are optional that is a lie, so the columns become nullable
* Principles that already hold (`docs/data-model.md`): prescribed and performed never share a table, typed value and unit are stored with the canonical value, every table with personal data has `user_id` and row level security, deleting an account deletes all its data
* The reference plan of the owner is personal data: it is imported into their own account and never enters the repository

## Options

Units
* A. Store only what was typed. Rejected: totals would mix units
* B. Store only canonical values. Rejected: 8 oz would come back as 226.8 g
* C. Typed value, unit and canonical value. Chosen, the pattern of `one_rep_maxes` and `set_logs`

Cups
* A. A cup is always 240 ml. Rejected: a cup of oatmeal is not a volume of water
* B. A density table. Rejected: invented numbers
* C. A cup with no food is 240 ml of liquid, a cup of a food is an own portion with grams. Chosen (decided)

Foods
* A. An external database. Rejected, see "Foods"
* B. A catalogue we write. Rejected: a content project with its own mistakes
* C. Free text plus own foods typed by the person. Chosen

Values in the log
* A. Reference the food and compute on read. Rejected: editing a food would rewrite history
* B. Copy at log time. Chosen, like `set_logs.bar_kg`

Menu and log
* A. One table with a flag "planned". Rejected: breaks "prescribed and performed never share a table"
* B. Separate tables, a copy of the line id on the log. Chosen

Targets of an imported plan
* A. Targets that belong to a meal plan and follow its status. Rejected (decided): activating a draft would silently change the numbers a person sees
* B. Targets independent of any menu, with their own history by date. Chosen (decided)

Preference flags
* A. Columns in `profiles`, like `hide_weight`. Rejected (decided): a coach with an accepted link reads the profile row, so the coach would learn that nutrition is on and that calories are hidden. ADR 0017 accepted this for the weight flag, but for nutrition even the fact of using the feature is sensitive
* B. A table `nutrition_preferences`, owner only. Chosen (decided)

## Decision

### Units and typed values

* Canonical units: mass in grams (g), volume in milliliters (ml), energy in kilocalories (kcal). No kilojoules
* Enum `food_entered_unit` (new in 0038): `g`, `ml`, `oz`, `fl_oz`, `cup_liquid`, `portion`. Their meaning is fixed:
  * `oz` avoirdupois ounce, 1 oz = 28.349523125 g
  * `fl_oz` US fluid ounce, 1 fl oz = 29.5735295625 ml
  * `cup_liquid` is 240 ml. It is for an entry with NO food (water, tea, a drink typed as a name)
  * `portion` is a count of an own portion of a food (1.5 of "cup", 1 of "piece"). The grams come from `food_portions` at log time and are copied
* Which unit is allowed:
  * With a food chosen: `g`, `oz` or `portion`. The values per 100 g are per 100 g, so a volume cannot be turned into grams (no density). `ml`, `fl_oz` and `cup_liquid` are refused with a message that offers a portion
  * With no food (free text name): `g`, `oz`, `ml`, `fl_oz`, `cup_liquid`. No nutrient values are copied, the person may type them. `portion` needs a food
* Which wins when both a unit and a portion label exist: `portion_label` is non null if and only if `entered_unit = 'portion'`, enforced by a CHECK. A portion label with any other unit is refused, and `portion` without a label is refused. So "1 cup of oatmeal" is `portion` plus the label "cup" with the grams of that portion, never 240 ml. A cup typed for a food that has no portion with that label is refused with an offer to create the portion
* Stored like weights: `entered_value` and `entered_unit` as typed, and the canonical `grams` (for `g`, `oz`, `portion`) or `ml` (for `ml`, `fl_oz`, `cup_liquid`), never both. Canonical values are rounded to two decimals, the entered value keeps what was typed (up to three decimals). Conversion constants live in `packages/shared` with tests. A CHECK ties the canonical value to the entered one within rounding for the fixed units
* Display (decided): each entry is shown as typed, with its own unit ("1.5 cup of oatmeal", "8 oz"). Totals are shown in canonical g, ml and kcal. There is no tie to `weight_unit` and no food unit preference in phase 2
* Sodium, fibre, sugar and other nutrients are not part of phase 2

### Foods

* Free text is always allowed: a log entry can be only a name with no numbers (up to 120 characters)
* Own foods: `foods` rows with `source = 'custom'` and `created_by` the person, values per 100 g all optional: `kcal_per_100g`, `protein_g`, `carbs_g`, `fat_g`. A food with no values is valid. Unique per person on the lower case name
* Own portions: `food_portions` (food, label up to 60 characters, grams above 0), for example cup, piece, spoon. Unique per food on the lower case label. A portion is how a cup of a solid is defined
* Foods are never shared between people and never public. The old values `open_food_facts` and `usda` of `food_source` stay in the type and nothing may write them
* No external food database. Reasons:
  * Owner decision: no licence and no cost
  * Open Food Facts: the database is under the Open Database Licence (ODbL, attribution and share alike), the contents under the Database Contents Licence (DbCL), and the images under CC BY-SA. That is a licence to track and a share alike duty
  * USDA FoodData Central: CC0 (public domain) and free, but it needs an API key and is rate limited (about 1000 requests per hour per IP at the time of writing). Check current terms before ever relying on them
  * The real reason: a search term typed by a person would leave our servers and tell a third party what that person eats. That is health data
  * Also a runtime dependency, regional gaps (the pilot eats local food) and a stream of values we did not review, in an app that must not give wrong numbers about food
  * If this is reconsidered it needs a new ADR (licence, privacy of the search, cost). Issue 213 is closed as not planned

### Food log (performed)

* `food_logs` after 0038, additive, old columns stay: `id`, `user_id`, `logged_on` (date), `meal` (`breakfast`, `lunch`, `dinner`, `snack`), `name` (text shown, up to 120, required for new rows, copied from the food), `food_id` (nullable, ON DELETE SET NULL so deleting a food keeps the history), `entered_value`, `entered_unit`, `portion_label`, `grams`, `ml`, `kcal`, `protein_g`, `carbs_g`, `fat_g`, `plan_item_id`, `notes` (up to 500), `created_at`
* Relaxed: `kcal` and `grams` become nullable, and the three macros lose `DEFAULT 0` and become nullable. A row can be just "I ate this". Existing rows keep their values
* Values copied at log time: from an own food and an amount, the app computes `kcal`, `protein_g`, `carbs_g`, `fat_g` for that amount and stores them with the `name`. Editing or deleting the food later changes nothing in history. The person can type the numbers or leave them empty, and a typed number is never overwritten
* Hidden values: with `hide_calories` or `hide_macros` on, hidden values are never sent to the client and never read for display, so the screen does not select those columns. The server may still read the per 100 g values at write time to compute the copy, because the copy is stored for when the flag is turned off. A test per screen checks the response and the query
* `plan_item_id`: uuid, no foreign key, a copy of the id of the menu line, written by the app when the person logs from the menu. It survives an edited or deleted menu, like `set_logs.planned_line_id`. Logging never edits the prescription
* Day window: insert policy with `app.in_check_in_window(user_id, logged_on)`. Update is allowed only for entries inside the window too (policy `USING` and `WITH CHECK` both use it), and the day, the owner and the creation time are not in the update grant. Entries older than the window cannot be edited, they stay readable and removable

### Water

* `water_logs`: `id`, `user_id`, `logged_on` (same window and policies), `entered_value`, `entered_unit`, `ml`, `created_at`. One row per amount added, so one addition can be removed. The day total is a sum with no bar
* `entered_unit` is restricted by a CHECK to `ml`, `fl_oz`, `cup_liquid`. A single addition is above 0 and up to 5000 ml

### Targets (prescribed)

* `nutrition_targets` after 0038: `id`, `user_id`, `valid_from` (date), `weekday` (1 Monday to 7 Sunday, nullable), `kcal`, `protein_g`, `carbs_g`, `fat_g`, `water_ml`, `source`, `created_at`. `kcal` becomes nullable. A CHECK requires at least one of the five values. No weight goal and no body composition goal. No link to any menu (decided)
* Precedence rule, one only: the target for a day D is found in the group of rows with the newest `valid_from` that is not later than D. In that group a row whose `weekday` equals the weekday of D beats the row with no weekday. If the group has neither, there is no target that day. A newer `valid_from` replaces the whole older group, it never merges with it
* Uniqueness: two partial unique indexes, `(user_id, valid_from) WHERE weekday IS NULL` and `(user_id, valid_from, weekday) WHERE weekday IS NOT NULL`, so NULL does not escape the rule
* History: `valid_from` cannot be earlier than today in the time zone of the profile (`app.profile_today`, so "today" depends on `profiles.timezone`), and EDITING is allowed only on rows whose `valid_from` is today or later. A past row never changes, so the target a past day was shown against never changes. To change a target the person adds a newer group from today on. The person MAY delete their own past target rows: a delete rewrites no other row and the data is theirs, so an owner delete policy stays (the one from the 0001 loop, kept as it is). Deleting an old group makes the days it covered fall back to the next older group, which is the choice of the person. The table level `UPDATE` of 0001 is REVOKED and the column level `GRANT UPDATE` covers only the value columns (`kcal`, `protein_g`, `carbs_g`, `fat_g`, `water_ml`), never `user_id`, `valid_from`, `weekday` or `source`
* A newer group does not merge with an older one. If the newest group has only a Saturday row, Monday to Friday have NO target from that date on. The screen that adds a group says so in a neutral line (issue 209)
* `source` uses a NEW enum `nutrition_target_source` with `manual` and `import`, created in 0038 and used by 0038 itself (a type created in a migration can be used in the same migration). Existing rows have the old `nutrition_source` values `manual`, `coach` or `ai`, and none is expected (no screen ever wrote one). The column is switched with `ALTER COLUMN source TYPE nutrition_target_source USING (CASE source::text WHEN 'import' THEN 'import' ELSE 'manual' END)::nutrition_target_source`: `manual` stays `manual`, and any `coach` or `ai` row becomes `manual` because the coach rows are void (ADR 0029) and a row the person can see is theirs. The audit in the header counts them first. The old `nutrition_source` type is left unused. No `ALTER TYPE ... ADD VALUE` anywhere
* The import preview has its own explicit step, separate from saving the menu: "use these targets from [date]", off by default. Saving a menu never writes targets. Only that step does, with the date the person chose, under the same policies

### Menu (prescribed), migration 0039

* `meal_plans`: `id`, `user_id`, `name` (up to 120), `notes` (up to 500), `starts_on`, `ends_on`, `source` (type `meal_plan_source`, a NEW enum with `manual` and `import`, created in 0039 in the same file that uses it), `status` (`draft`, `active`, `finished`), `created_at`. One `active` plan per person (partial unique index), the rules of activate, finish and remove from ADR 0015
* `meal_plan_items`: `id`, `meal_plan_id`, `weekday` (1 to 7 or null), `meal`, `position`, `food_id` (nullable, ON DELETE SET NULL), `name` (up to 120), `entered_value`, `entered_unit`, `portion_label`, `grams`, `ml`, optional `kcal`, `protein_g`, `carbs_g`, `fat_g` as written in the plan, `notes` (up to 200). Same unit rules as the log. The owner is the one of the plan
* How a weekday combines with the every-day items: a day for a weekday REPLACES the every-day items of the same meal slot only. Other meals of that weekday keep the every-day items. A weekday that lists no meal changes nothing
* No menu table shares columns with `food_logs`. Copying a menu line to the log is a user action that inserts a `food_logs` row with `plan_item_id` and leaves the menu line as it was

### Preferences (decided)

* Table `nutrition_preferences` (0038): `user_id` primary key and foreign key to `profiles` ON DELETE CASCADE, `nutrition_enabled`, `hide_calories`, `hide_macros` (boolean NOT NULL DEFAULT false), `updated_at`
* RLS owner only: select, insert, update and delete for `user_id = (SELECT auth.uid())`. No coach, no admin, nothing for `anon`. Column level grants like `hide_weight`: insert of `user_id` and the three flags, update of the three flags and `updated_at` only, never `user_id`. The row is created by the app on the first change (an upsert under the policies)
* Fail closed: no row means nutrition off and the defaults. If the row cannot be read, the app treats nutrition as off and calories and macros as hidden, and queries no nutrition table. A test covers the error path
* Why not `profiles`: see the options. A coach with an accepted link reads the profile row, and the existence of the flags would show a sensitive fact. Water has no flag (question for the health reviewer in ADR 0029)
* ADR 0017 stays as it is for `hide_weight`

### Limits in the database (ADR 0009)

* Every free text column has a character CHECK (values above). Number ranges (decided, the tighter ranges of the reviewer):
  * Per 100 g: kcal 0 to 1000, protein, carbs and fat each 0 to 100, and protein plus carbs plus fat at most 105 (a small tolerance for rounding), as a CHECK
  * Per entry: grams or ml above 0 up to 5000, kcal 0 to 8000, protein, carbs and fat 0 to 1000 g, portion grams above 0 up to 5000, entered value above 0 up to 100000
  * Targets: kcal above 0 up to 10000, protein above 0 up to 500, fat above 0 up to 500, carbs above 0 up to 1500, water above 0 up to 10000 ml
  * Water: one addition above 0 up to 5000 ml
* These are sanity ranges against typing mistakes and hostile input. They are not health limits (ADR 0029)
* Caps per person, enforced by triggers with advisory locks as for pending coach requests: 500 own foods, 20 portions per food, 500 target rows, 20 meal plans, 600 items per plan, 100 food log entries per person and day, 50 water additions per person and day. A reached cap raises 23514 with the prefix `limit_reached:`
* The cap triggers are SECURITY INVOKER (counts under row level security) and return early when the owner of the new row is not the caller, so a stranger learns nothing from the threshold and takes no lock of somebody else (migration 0038). Note for issue 209: `INSERT ... ON CONFLICT DO UPDATE` still fires the BEFORE INSERT cap trigger, so a person at the cap cannot upsert an existing row. Edit an existing row with an `UPDATE` by id instead
* A new target row needs `valid_from` from today up to today plus 366 days (the insert policy), so a date years away cannot be planted. `nutrition_preferences.updated_at` is set by a trigger
* On `food_logs` and `meal_plan_items`, `entered_value`, `entered_unit` and `portion_label` are nullable because a row with only a name is valid. CHECKs: `portion_label` is non null if and only if `entered_unit = 'portion'`, and a value and a unit come together. `food_id` is ON DELETE SET NULL, so "a portion needs a food" is validated at write time only (the CHECK cannot see the food), and an old row may keep `portion` with a null `food_id` after its food is deleted, which is fine because the grams and the label were copied

### Security and privacy

* Row level security on every new and reshaped table, single owner (`user_id = (SELECT auth.uid())`, for foods the creator). `food_portions` and `meal_plan_items` check the owner through their parent. No coach policy, no admin policy, nothing for `anon`
* References: the restrictive policy `food_logs_refs_*` of migration 0001 (section 14) uses `app.food_visible(food_id)`. The same restrictive reference policy applies to `meal_plan_items.food_id` and `food_portions.food_id`. `app.food_visible` is SECURITY INVOKER and asks `public.foods`, so once the foods policies are creator only it sees the own foods only. A test uses the food id of ANOTHER person in an insert and an update of `food_logs`, `food_portions` and `meal_plan_items` and expects a refusal
* Functions are `SECURITY INVOKER`, empty `search_path`, `EXECUTE` for `authenticated` only, no owner argument, covered by `function-grants.test.ts`
* Never log nutrition data, never put it in an address, a cache key or analytics. Server actions use POST only and take the owner from the session
* Export (decided): `export_my_data` keeps the key `custom_foods` and ADDS `food_portions`, `water_logs`, `nutrition_preferences` and `meal_plans` (each with `items`). `food_logs` and `nutrition_targets` keep their keys with the new columns. Erasure: `foods` already cascades from `profiles` (`created_by`, ON DELETE cascade), and all new tables cascade too. `account-erasure.test.ts` is extended. `docs/account-export-erasure.md` is updated by the migration PR
* Hidden by preference means not read for display. The export is the person's own data and contains everything

### Enums and why there is no ALTER TYPE (decided)

* `drizzle-orm` `migrate()` opens ONE transaction around all pending migrations (`packages/db/node_modules/drizzle-orm/pg-core/dialect.js`), also on a fresh database and in the PGlite test helper. A value added with `ALTER TYPE ... ADD VALUE` in 0038 and used in 0039 would fail with "unsafe use of new value". So the design never adds a value to an existing enum
* 0038 creates `nutrition_target_source` (`manual`, `import`) and `food_entered_unit`, and uses them in the same file. 0039 creates `meal_plan_source` (`manual`, `import`) in the file that uses it. A type created in a migration can be used in the same transaction
* The old `nutrition_source` (`manual`, `coach`, `ai`) is used by no column after 0038. The policies and CHECKs that mention `source` are recreated in 0038 against the new type

### Import format (targets and a menu)

* Canonical JSON first (`nutritionImportSchema`, strict zod in `packages/shared`, version 1), markdown second (a small line reader that builds the same object, no library), both validated by one schema. `parseNutritionText(source, locale)`: a first character `{` is JSON, anything else markdown. The file is read in the browser as data, parsed again on the server at confirm, and written with the session of the person. Nothing from the file is evaluated, executed, fetched or rendered as HTML
* The file is made by the person (for example from a plan a professional gave them). There is no screen text or prompt that asks the person to paste their food or health data into a third party assistant, and the nutrition import does not offer the assistant prompt that the routine import has (decided). The documentation says to keep health data out of third party tools
* Preview before saving: targets, foods, the menu by weekday and meal as it will show, errors with the file line and a code, warnings (values hidden by the preferences, foods that do not exist, items with no amount, a unit that needs a portion, a very low kcal target, see ADR 0029). Nothing is saved until the person confirms. A plan always enters as `draft` through `public.create_meal_plan(jsonb)`, all or nothing. The targets step is separate and off by default (see Targets)
* Errors and logs: import errors carry the line number and a stable code only, never the text of the file. Nothing from the file is logged. Server Action errors never echo input
* Foods in the file are matched with the own foods by name, ignoring case and accents. Unknown names are listed to choose an own food, to create it from the `foods` section, or to keep as free text. Never silently. Creating foods happens inside `create_meal_plan`, in the same transaction
* The file never creates a coach, a weight, a body measure or a goal about the body. Keys not in the format are errors (strict schema)
* Hard limits, counted before parsing: 100 KB in bytes, 8 levels of nesting, no `__proto__`, `constructor` or `prototype` key, 14 target rows, 200 foods, 10 portions per food, 8 menu days (one per weekday plus one for every day, no repeats), 8 meals per day, 30 items per meal, 600 items in all, strings from 1 to the length of the column, numbers in the database ranges. Strings refuse NUL and other control characters, line separators and bidirectional controls (only tab and line breaks), as ADR 0016. The markdown reader keeps the limits of ADR 0018: lines up to 4000 characters, tables up to 60 rows, headings up to `###`, no nested lists
* A file valid in an earlier version keeps working: later versions only add optional fields

JSON shape (version 1):

| Key | Type | Notes |
| --- | --- | --- |
| `version` | `1` | required |
| `name` | text up to 120 | required |
| `notes` | text up to 500 | optional |
| `targets[]` | up to 14 | optional. `weekday` 1 to 7 or absent, and any of `kcal`, `proteinG`, `carbsG`, `fatG`, `waterMl`, at least one. The date they apply from is not in the file, the person chooses it in the preview |
| `foods[]` | up to 200 | optional. `name`, optional `kcalPer100g`, `proteinPer100g`, `carbsPer100g`, `fatPer100g`, optional `portions[]` with `label` and `grams` |
| `menu[]` | up to 8 days | `weekday` 1 to 7 or absent (every day), `meals[]` with `meal` and `items[]`. A weekday replaces the same meal slot of the every-day items |
| item | up to 30 per meal | `food` (a name) or `text` or both. `amount` and `unit` (`g`, `oz`, `ml`, `fl_oz`, `cup_liquid`, `portion`). With `portion` the item also has `portion` (the label). With a `food`, `unit` is `g`, `oz` or `portion`. Optional `kcal`, `proteinG`, `carbsG`, `fatG` as written in the plan, optional `notes` |

* Markdown shape (Spanish words accepted, as in ADR 0018): a title `# Name`, `notes: ...`, a `## Targets` table (`day`, `kcal`, `protein`, `carbs`, `fat`, `water`), a `## Foods` table (`food`, `kcal`, `protein`, `carbs`, `fat`, `portions` as `label=grams;label=grams`), then `## Every day` or `## Monday` headings with `### Breakfast` (`Lunch`, `Dinner`, `Snack`) per meal, and list items such as `* Example oatmeal | 1.5 x cup`. Amount syntax: `60 g`, `2 oz`, `250 ml`, `8 fl oz`, `1 cup` (a cup of liquid, only for an item with no food), and `1.5 x cup` (1.5 of the portion called cup, only for an item with a food). `1 cup` on an item with a food is an error that says to write `1 x cup`. A line with no food starts with `text: ...`. Optional keys after the amount, each `key: value`: `kcal: 108`, `protein: 5`, `carbs: 20`, `fat: 3` (grams, the numbers as written in the plan) and `notes: ...`. A key that is not in this list is an error. A line that is not a heading, a key, a list item or a table row is an error with its line number
* Fictitious examples with the arithmetic in `docs/examples/README.md`: `docs/examples/nutrition-import.example.json` and `.md`, equal in both formats. The foods and numbers are invented and are not a recommendation. A test in the import PR keeps both valid and equal. The reference plan of the owner is never read or committed

### What the migrations contain

Migration 0038 (issue 207), additive, with a rollback and audit header, rehearsed on gym-QAE then applied to gym-dev:
* New enums `nutrition_target_source` (`manual`, `import`) and `food_entered_unit`. No `ALTER TYPE ... ADD VALUE`. `nutrition_targets.source` is switched to the new type with the mapping above
* `nutrition_preferences` with its policies and column grants (replaces the flags that were planned in `profiles`; issue 207 and 209 are updated)
* Reshape `foods`, `food_logs`, `nutrition_targets` as above, add `food_portions` and `water_logs`, CHECK ranges (NOT VALID where old rows might break, then validated), the caps, the unit and portion CHECKs, the two partial unique indexes of targets
* Close the coach access, with the policies as they really are:
  * `food_logs_select` and `nutrition_targets_select` were created by the loop in migration 0001 (section 10) with the branch `OR app.coach_can(user_id, 'nutrition')`. DROP and CREATE them owner only
  * Migration 0003 (lines 45 to 66) dropped the separate coach insert and update policies and merged the coach branch into `nutrition_targets_insert` and `nutrition_targets_update` with `OR (source = 'coach' AND app.is_coach() AND app.coach_can(user_id, 'nutrition'))`. DROP and CREATE those two owner only (or `ALTER POLICY`), with the window and immutability rules of targets
  * Rewrite the restrictive `nutrition_targets_provenance_insert` and `_update` (0001, section 10) so only the new enum values `manual` and `import` pass and no coach branch remains
  * Replace the `foods` policies of 0001 (section 13): `foods_select` shows rows with `created_by IS NULL` to everybody, and `foods_insert`, `foods_update` and `foods_delete` have an admin branch for those rows. All four become creator only with `source = 'custom'`. Audit and handle any row with `created_by IS NULL` (expected none)
  * Drop the unique index `foods_external` (it covers only non custom sources, which a CHECK now forbids), or leave it inert and say so in the header
  * Strip `nutrition` from every existing `coach_clients.scopes` (`scopes` is `coach_scope[]`) with `array_remove`, and declare every old nutrition grant void. Add a CHECK so the value cannot be set again. The enum value stays (it cannot be dropped) and `app.coach_can(..., 'nutrition')` is used by no policy. The audit counts the links changed
  * Order in the file: the `array_remove` UPDATE runs BEFORE the CHECK is added. A link left with empty `scopes` stays accepted and is harmless, no policy reads anything for an empty scope list
* Policies and grants, an explicit list of every object to DROP and CREATE (or ALTER POLICY). Permissive policies are ORed, so a new policy added next to an old one defeats the new rule. The old ones must go:
  * `food_logs_insert` and `food_logs_update` (created by the 0001 loop, owner only, no window): DROP and CREATE with `app.in_check_in_window(user_id, logged_on)` in `WITH CHECK` (insert) and in `USING` and `WITH CHECK` (update). `food_logs_delete` and `nutrition_targets_delete` (owner only) stay as they are
  * `nutrition_targets_insert` and `nutrition_targets_update` (the 0003 versions): DROP and CREATE owner only, insert with `valid_from >= app.profile_today(user_id)`, update with that condition in `USING` and `WITH CHECK`
  * `food_logs_select` and `nutrition_targets_select`: DROP and CREATE owner only
  * `nutrition_targets_provenance_insert` and `_update`: DROP and CREATE (restrictive), `source = 'manual'` in 0038 and `manual` or `import` once the new enum exists (it is created in the same file, so both values are allowed in 0038 itself)
  * `food_logs_refs_insert` and `_update` (restrictive, `app.food_visible(food_id)`): kept, and the same kind of policy is added on the new tables
  * `foods_select`, `foods_insert`, `foods_update` and `foods_delete`: DROP and CREATE creator only
  * `REVOKE UPDATE` (and `REVOKE INSERT` where the column list differs) on `food_logs` and `nutrition_targets` for `authenticated`, which 0001 granted at table level, BEFORE the column level grants. Then `GRANT INSERT (...)` and `GRANT UPDATE (...)` by column. Without the REVOKE a table level grant makes every column grant meaningless and `user_id`, `logged_on`, `valid_from`, `weekday` and `source` stay updatable
  * New tables get their policies owner only from the start: `food_portions`, `water_logs` (with the window on insert and update), `nutrition_preferences`
* RLS, indexes on foreign keys, `export_my_data` and erasure extended
* Audit queries in the header: counts in `foods`, `food_logs`, `nutrition_targets` (expected 0), rows with `source` coach or ai, foods with `created_by IS NULL`, links that had the `nutrition` scope, and the policies before and after
* Tests: another person, a coach with and without the old scope, a coach with every scope, admin and anonymous read and write nothing; a coach cannot write targets or create `source = 'coach'`; the food id of another person is refused in `food_logs` and `food_portions`; the window; immutability of past targets and precedence; ranges and caps; unit and portion CHECKs; copied values do not change when the food is edited or deleted; the preferences table fails closed; `function-grants.test.ts`; export and erasure
* Tests that prove the policies and grants: an insert into `food_logs` or `water_logs` for a day 20 days back is refused, and so is an update that edits an entry older than 14 days; a past target (`valid_from` before today) cannot be edited and a target cannot be inserted with an earlier `valid_from`; an update of `user_id`, `logged_on`, `valid_from`, `weekday` or `source` is refused by the missing grant; the owner can delete a past target; the old permissive policies no longer exist (a query of `pg_policies` in the test)

Migration 0039 (issue 208), after 0038:
* `meal_plan_source` enum (`manual`, `import`) created in this file, `meal_plans`, `meal_plan_items`, the partial unique index for one active plan, owner RLS, caps, CHECKs, and the restrictive reference policy with `app.food_visible(food_id)` on `meal_plan_items`. Nothing alters an existing enum
* `public.create_meal_plan(jsonb)`: `SECURITY INVOKER`, empty `search_path`, no owner argument, limits like `create_program`. It creates the draft plan, its items and the foods the person chose to create, all in one transaction, and refuses anonymous and signed out callers (42501) and out of limit input (23514, `limit_reached:` for caps). It does not write targets: that is the separate explicit step, a normal insert under the policies. Issue 208 should be updated to say so
* Export and erasure for the new tables
* Tests: one active plan, all or nothing, hostile input, the food id of another person in an item is refused, no table shares columns with `food_logs`

## Consequences

* Easier: the log is useful with a name alone, history never changes, one set of conversion rules serves foods, water and the menu, targets have a clear history, no licence and no third party sees what a person eats, and a coach never sees even whether nutrition is on
* Harder: people type their own foods. A cup of a solid needs a portion first, a deliberate friction against made up numbers
* Harder: a second small table for three flags, and the app must read it to know if nutrition is on
* Harder: past targets cannot be edited, only replaced from today on. The person can delete old rows (the cap is 500 target rows per person), and "today" follows `profiles.timezone`
* Harder: two migrations change existing tables and policies. The audit and the rehearsal on QAE are part of the work
* Risk, accepted: the pilot has five people, so caps and ranges are generous but already tighter than first proposed
* Would make us reverse or revisit: a need for foods that cannot be typed by hand (new ADR on an external source), an owner decision to share foods, or a health reviewer rejecting the optional numbers

## Open questions for the owner

* None blocking after the decisions above. Still to confirm: that past targets cannot be edited (only replaced from today on), and the per person caps

## Rollback

* 0038 and 0039 are additive. Roll the app back first, then follow the headers: drop the new tables and columns, switch `nutrition_targets.source` back to the old type (every row is `manual` or `import`, and `import` has no home there so it becomes `manual`), restore nullability and defaults of the old columns, and restore the coach policies of migrations 0001 and 0003 only if the owner decides so (the removed `nutrition` scopes are not restored). No enum value was added, so there is no enum change to undo. Data lost on rollback: everything logged in the new columns and tables

## Addendum 2026-11-15: decisions of the screens of issue 210

### Resumen

* El filtro de Mis alimentos corre en el navegador y no pone nada en la direccion (la regla de no poner datos de nutricion en una direccion). La direccion del registro solo lleva una fecha
* DECISION DE SEGURIDAD del jefe tecnico, aceptada para el dueno: NO hay total de gramos ni de mililitros de comida en el dia. La suma de la masa de todo lo comido es un numero nuevo de ingesta que el ADR 0029 no pide. Solo se muestran la suma de kcal y las sumas de macros cuando son visibles, y el agua como su propio dato. Con calorias y macros ocultos el registro muestra nombres, cantidades como se escribieron y agua
* Al editar una entrada, si cambia la cantidad de una entrada que viene de un alimento, se reescriben TODAS las columnas de valores (kcal y macros, tambien las ocultas) desde el alimento por los gramos nuevos (los valores por 100 g se pueden leer al escribir, ADR 0029). Una columna visible que la persona edito en el mismo guardado conserva lo que escribio. Si el alimento ya no existe, los valores derivados quedan en null (desconocido), nunca un numero viejo. Una entrada de texto libre conserva los numeros escritos. Una copia fuera del rango del CHECK queda en null. Si la cantidad no cambia, solo se escriben las columnas visibles
* Al editar una entrada con porcion, la porcion se vuelve a leer de food_portions por su etiqueta mientras el alimento exista, para que los gramos no se desvien por una division de numeros redondeados
* Al registrar con un alimento propio, el servidor lee el alimento en el momento y copia los valores. Un valor visible sale del formulario (rellenado y editable), un valor oculto sale de la copia del alimento o queda vacio
* Un alimento y sus porciones no se guardan de forma atomica (hace falta una funcion de base de datos, una migracion, y queda como issue de seguimiento). Al editar, se valida todo el formulario, el trabajo de porciones va ANTES de la unica actualizacion del alimento, las etiquetas que cambian pasan por etiquetas temporales (el indice unico no es diferible, asi que un intercambio o una cadena de renombres funciona) y ante cualquier fallo se restauran las porciones desde una copia y se dice con honestidad el estado: restaurado, a medias, o creado sin porciones. Al crear, si falla el borrado compensatorio, el reintento con el mismo nombre completa el alimento sin porciones en vez de dar un duplicado confuso
* Quitar una entrada o una cantidad de agua se permite fuera de la ventana. La confirmacion es corta, en la misma linea

### Summary

* The filter of My foods runs in the browser and puts nothing in the address (the rule of no nutrition data in an address). The address of the log holds only a date
* SAFETY DECISION of the tech lead, accepted for the owner: there is NO total of the grams or the milliliters of food for a day. The sum of the mass of everything eaten is a new intake number that ADR 0029 does not ask for. Only the kcal sum and the macro sums are shown when visible, and the water as its own fact. With calories and macros both hidden the log shows names, amounts as typed and water
* When the amount of an entry that came from a food changes on edit, ALL the value columns (kcal and macros, the hidden ones too) are rewritten from the food times the new grams (the per 100 g values may be read at write time, ADR 0029). A visible column that the person edited in the same save keeps what they typed. If the food no longer exists the derived values become null (unknown), never a stale number. A free text entry keeps its typed numbers. A copy outside the CHECK range stays null. When the amount does not change only the visible columns are written
* When an entry with a portion is edited, the portion is read again from food_portions by its label while the food exists, so the grams do not drift through a division of rounded numbers
* When logging with an own food the server reads the food at that moment and copies the values. A visible value comes from the form (prefilled and editable), a hidden value comes from the copy of the food or stays empty
* A food and its portions are not saved atomically (that needs a database function, a migration, and it is tracked as a follow up issue). On edit the whole form is validated first, the portion work runs BEFORE the one destructive update of the food, labels that change go through temporary labels (the unique index is not deferrable, so a swap or a chain of renames works), and on any failure the portions are restored from a snapshot and the state is reported honestly: restored, half changed, or created without portions. On create, if the compensating delete fails, a retry with the same name completes the food that has no portions instead of giving a confusing duplicate error
* Removing an entry or an amount of water is allowed outside the window. The confirmation is short, in the same line

## Addendum 2026-11-15: decisions of the import of issue 211

### Resumen

* El importador de objetivos y menu (issue 211) se construyo como pide este ADR: JSON primero, markdown despues, un solo esquema zod estricto, vista previa, siempre borrador por `public.create_meal_plan(jsonb)` en una sola llamada, y los objetivos en un paso aparte. No hay migracion
* `parseNutritionText(source)` no recibe el idioma: los errores son una LINEA y un CODIGO estable, nunca el texto del archivo ni el mensaje de zod. Las frases en es y en viven en `Nutrition.import.errors` de la app web, no en `packages/shared`. Sigue valiendo: una primera letra `{` es JSON, cualquier otra cosa es markdown
* Limites duros, contados antes de analizar: 100 KB en bytes, 10000 lineas (un retorno de carro suelto cuenta), 8 niveles de anidacion, lineas de markdown de hasta 4000 caracteres, tablas de hasta 60 filas (los alimentos pueden seguir en otra tabla `## Foods`, hasta 200 en total), sin las claves `__proto__`, `constructor` ni `prototype`, sin claves repetidas en un objeto JSON, y los topes del esquema (14 filas de objetivos, 200 alimentos, 10 porciones por alimento, 8 dias, 8 tomas por dia, 30 lineas por toma, 600 lineas en total)
* Higiene del texto igual que la funcion: un nombre rechaza todo control (tambien tabulador y salto de linea), separadores de linea y de parrafo, controles bidi y un nombre hecho solo de espacios invisibles. Una nota admite tabulador y saltos. La app es un poco mas estricta (tambien rechaza cero ancho, marcas de direccion, BOM interno y sustitutos sueltos). Una prueba lee las clases de caracteres del propio SQL de 0039 y comprueba cada punto de codigo del plano basico
* Numeros: JSON exige numeros (un numero escrito como texto es error). Los valores admiten 2 decimales y una cantidad 3, porque la columna redondea y un redondeo callado cambia lo escrito. En markdown la coma y el punto son el decimal, y una cantidad como `1,500` se rechaza por ambigua (1,5 o 1500) en vez de adivinar
* Alimentos del archivo contra alimentos propios, por nombre sin mayusculas, acentos ni espacios repetidos: `own` (se usa el propio, no se crea nada), `new` (el archivo lo define y no existe: se crea y se lista), `unknown` y `ambiguous` (la persona elige un alimento propio o dejar las lineas como texto, el guardado espera). Un alimento propio al que le falta la porcion que pide una linea tambien espera una respuesta. Dejar como texto una linea con porcion pasa la cantidad escrita a la nota (`1.5 cup`), nunca a un numero que signifique otra cosa
* Valores ocultos (decision): la vista previa se arma en el servidor y los numeros ocultos NO salen en la respuesta. La persona lee en palabras neutras que algunos numeros del archivo no se muestran porque los oculto. Lo que se guarda sigue el ADR 0029 ("preferencias de visualizacion, el almacenamiento funciona igual"): el menu, los alimentos y los objetivos se guardan tal como los escribe el archivo, ocultos incluidos, y reaparecen si la persona deja de ocultarlos. El texto del archivo es de la propia persona y vive solo en la memoria de su navegador
* Objetivos: paso aparte, casilla apagada, fecha por defecto hoy hasta hoy mas 366 dias en la zona horaria del perfil, un solo `INSERT` del grupo con `source = 'import'`, y se rechaza un grupo si ya hay uno que empieza ese dia. Guardar el menu nunca escribe objetivos y este paso nunca llama a `create_meal_plan`. La casilla debe llegar exactamente como `on`
* Errores de la base: cuatro codigos fijos (`limit_reached`, `rejected`, `save_failed`, `unavailable`). Un JSON mal formado (NUL, escape malo, sustituto suelto) falla en el `$1::jsonb` ANTES de la funcion y PostgreSQL real puede adjuntar un CONTEXT con un trozo de la carga: la app no devuelve ni registra jamas el `message`, el `detail` ni el `where`, solo mira el `code` y el prefijo `limit_reached:`. Con pruebas
* Review de la issue 211: lo oculto se guarda TAL COMO SE ESCRIBE en la importacion, y eso DIFIERE de la pantalla de objetivos manuales (que nunca guarda un valor oculto porque la persona no lo escribe). Motivo: la importacion no pierde nada del plan, coincide con la exportacion (que contiene todo) y con el precedente del registro (los valores copiados de un alimento se guardan aunque esten ocultos). Queda como pregunta para la persona revisora de salud (issue 221): con las dos banderas encendidas se puede marcar "usar estos objetivos" para filas cuyos numeros estan todos ocultos
* Los topes se distinguen comparando el texto fijo de la migracion (nunca se devuelve): 20 menus, 500 alimentos propios o 20 porciones, 500 filas de objetivos, y un tope general. Cada frase dice lo que existe hoy para hacer: no se pide quitar un menu mientras no haya pantalla de menus (issue 212). 42501 y un token vencido (PGRST301) dicen que la sesion termino
* Un segundo guardado del mismo archivo crearia otro borrador: antes de llamar a la funcion se leen solo ids de `meal_plans` con `source = 'import'`, el mismo nombre y menos de 10 minutos, y se responde con una frase fija. La vista previa envia la lista de alimentos propios UNA vez y dibuja las filas por paginas de 20
* Entrada: un enlace en la pagina de objetivos hacia `/app/nutrition/import`. No es una seccion del control de secciones. Todo queda detras de `NUTRITION_ENABLED`
* No hay indicacion para un asistente: el texto de la pantalla pide no pegar el archivo en un asistente de terceros

### Summary

* The import of targets and a menu (issue 211) was built as this ADR asks: JSON first, markdown second, one strict zod schema, a preview, always a draft through `public.create_meal_plan(jsonb)` in one call, and the targets in a separate step. No migration
* `parseNutritionText(source)` takes no language: errors are a LINE and a stable CODE, never the text of the file or the message of zod. The Spanish and English sentences live in `Nutrition.import.errors` in the web app, not in `packages/shared`. Still true: a first character `{` is JSON, anything else is markdown
* Hard limits, counted before parsing: 100 KB in bytes, 10000 lines (a lone carriage return counts), 8 levels of nesting, markdown lines up to 4000 characters, tables up to 60 rows (foods can go on in another `## Foods` table, 200 in all), no `__proto__`, `constructor` or `prototype` key, no key repeated in a JSON object, and the caps of the schema (14 target rows, 200 foods, 10 portions per food, 8 days, 8 meals per day, 30 lines per meal, 600 lines in all)
* Text hygiene like the function: a name refuses every control (tab and line feed too), line and paragraph separators, bidi controls and a name made only of invisible spaces. A note allows tab and line breaks. The app is a little stricter (it also refuses zero width characters, direction marks, an inner BOM and lone surrogates). A test reads the character classes from the SQL of 0039 itself and checks every code point of the basic plane
* Numbers: JSON needs numbers (a number written as text is an error). Values take 2 decimals and an amount 3, because the column rounds and a silent rounding changes what was written. In markdown a comma and a dot are the decimal mark, and an amount such as `1,500` is refused as ambiguous (1.5 or 1500) instead of guessed
* Foods of the file against own foods, by name ignoring case, accents and repeated spaces: `own` (the own food is used, nothing is created), `new` (the file defines it and it does not exist: it is created and listed), `unknown` and `ambiguous` (the person chooses an own food or keeps the lines as text, saving waits). An own food that lacks the portion a line asks for also waits for an answer. Keeping a portion line as text moves the typed amount into the note (`1.5 cup`), never into a number that means something else
* Hidden values (decision): the preview is built on the server and the hidden numbers are NOT in the response. The person reads in neutral words that some numbers in the file are not shown because they chose to hide them. What is stored follows ADR 0029 ("display preferences only, storage works as before"): the menu, the foods and the targets are saved as the file writes them, hidden ones included, and show again if the person stops hiding them. The text of the file is the person's own and lives only in the memory of their browser
* Targets: a separate step, the box off, the date today by default up to today plus 366 days in the time zone of the profile, one `INSERT` of the group with `source = 'import'`, and a group is refused when one already starts that day. Saving the menu never writes targets and this step never calls `create_meal_plan`. The box has to arrive exactly as `on`
* Database errors: four fixed codes (`limit_reached`, `rejected`, `save_failed`, `unavailable`). Malformed JSON (NUL, a bad escape, a lone surrogate) fails at the `$1::jsonb` cast BEFORE the function and real PostgreSQL may attach a CONTEXT with a piece of the payload: the app never returns or logs the `message`, the `detail` or the `where`, it only looks at the `code` and the `limit_reached:` prefix. With tests
* Review of issue 211: hidden values are stored AS WRITTEN on import, and that DIFFERS from the manual targets screen (which never stores a hidden value because the person does not type it). Reason: the import loses nothing of the plan, it matches the export (which holds everything) and the precedent of the log (values copied from a food are stored even when hidden). It stays as a question for the health reviewer (issue 221): with both flags on the person can tick "use these targets" for rows whose numbers are all hidden
* The caps are told apart by comparing the fixed text of the migration (never returned): 20 menus, 500 own foods or 20 portions, 500 target rows, and a general cap. Each sentence says what exists today to do about it: a person is not asked to remove a menu while there is no menu screen (issue 212). 42501 and an expired token (PGRST301) say the session ended
* A second save of the same file would make another draft: before calling the function only ids are read from `meal_plans` with `source = 'import'`, the same name and under 10 minutes, and a fixed sentence answers. The preview sends the list of own foods ONCE and draws the rows in pages of 20
* Entry: a link on the targets page to `/app/nutrition/import`. It is not a section of the section control. All of it sits behind `NUTRITION_ENABLED`
* There is no assistant prompt: the text of the screen asks not to paste the file into a third party assistant


## Addendum 2026-11-16: decisions of the menus of issue 212

### Resumen

* La migracion 0040 agrega `public.activate_meal_plan(uuid, date)`, `public.finish_meal_plan(uuid)` y `public.remove_meal_plan(uuid)` y quita `status`, `starts_on` y `ends_on` del permiso UPDATE por columna de `meal_plans` (queda `name` y `notes`). Cierra el criterio de la revision de 0039: ya no se puede pasar un borrador a activo ni un terminado a activo con un UPDATE, ni activar sin fecha o con una en 2099, ni dejar activo al menu anterior
* Reglas del ADR 0015 aplicadas al menu: ventana de 14 dias atras a 90 adelante con `app.profile_today`, un candado por persona, el menu activo anterior se termina en la misma transaccion y la funcion devuelve su id, un menu terminado nunca se activa de nuevo, activar el menu activo solo mueve su fecha, terminar dos veces no cambia nada, quitar se permite en cualquier estado y las lineas se van por cascada
* DECISION, menu vacio: un borrador sin lineas NO se activa (`plan_empty:`). Activar termina el menu que la persona usa hoy: cambiarlo por uno vacio apagaria en silencio el menu del dia y no habria nada que copiar al registro. Un menu activo que se vacio despues si puede mover su fecha
* DECISION, terminar un borrador: se rechaza (`plan_not_active:`). Un borrador que no se quiere se quita. `finish_program` lo deja pasar y la app nunca lo ofrece, aqui la base de datos lo niega
* DECISION de seguridad: `activate_meal_plan` y `finish_meal_plan` son SECURITY DEFINER, a diferencia del resto de las funciones de este modelo (que son INVOKER). Con el permiso de `status` quitado, una funcion INVOKER no podria escribirlo y un disparador que "deja pasar si hay una bandera" es peor, porque cualquiera puede poner la bandera. Se endurecen como `erase_my_account`: `search_path = ''`, nombres calificados, sin SQL dinamico, sin argumento de dueno (la persona es `auth.uid()`), CADA sentencia filtra por `user_id`, un menu ajeno da `plan_not_found` igual que un id que no existe, `REVOKE` a PUBLIC y anon y `EXECUTE` solo a authenticated. `remove_meal_plan` sigue siendo INVOKER (el permiso DELETE no cambia)
* La importacion (issue 211) solo INSERTA borradores y lee ids, asi que no cambia. `export_my_data` no cambia: no hay tabla ni columna nueva
* Pantallas: Menus es una seccion nueva (`log`, `menus`, `foods`, `targets`). El menu del dia sale solo para el menu ACTIVO que ya empezo y no ha terminado, en un dia de la ventana del registro. Copiar al registro usa el mismo constructor de filas y la misma sentencia que el registro mas `plan_item_id`: el monto es el escrito en el menu, los valores se copian SOLO si son visibles (un valor oculto no se selecciona y la fila lleva null), y el menu no se toca
* El bloque de Hoy no selecciona ningun valor de comida. Ninguna pantalla de menus tiene totales, conteos, restante, porcentaje, barra ni comparacion con el registro o con un objetivo. Los mensajes de error son frases neutras en tinta, sin rojo
* Pregunta abierta para la persona revisora (docs/nutrition-copy-review.md): con calorias y macros ocultos el menu del dia se muestra con nombres y cantidades. Un menu con fecha futura termina al anterior de inmediato, como los programas

### Summary

* Migration 0040 adds `public.activate_meal_plan(uuid, date)`, `public.finish_meal_plan(uuid)` and `public.remove_meal_plan(uuid)` and removes `status`, `starts_on` and `ends_on` from the column level UPDATE grant of `meal_plans` (`name` and `notes` stay). It closes the criterion of the review of 0039: a draft can no longer become active, nor a finished menu, with an UPDATE, nor can a menu be activated with no date or with one in 2099, nor leave the previous menu active
* The rules of ADR 0015 applied to the menu: a window of 14 days back to 90 ahead with `app.profile_today`, one lock per person, the previous active menu is finished in the same transaction and the function returns its id, a finished menu is never activated again, activating the active menu only moves its date, finishing twice changes nothing, removing is allowed in any status and the lines go by cascade
* DECISION, empty menu: a draft with no lines is NOT activated (`plan_empty:`). Activating finishes the menu the person uses today: swapping it for an empty one would silently switch the menu of the day off and leave nothing to copy to the log. An active menu that was emptied afterwards can still move its date
* DECISION, finishing a draft: refused (`plan_not_active:`). A draft that is not wanted is removed. `finish_program` lets it through and the app never offers it, here the database refuses it
* Security DECISION: `activate_meal_plan` and `finish_meal_plan` are SECURITY DEFINER, unlike the rest of the functions of this model (INVOKER). With the grant on `status` removed, an INVOKER function could not write it, and a trigger that "lets it through when a flag is set" is worse because anybody can set the flag. They are hardened like `erase_my_account`: `search_path = ''`, qualified names, no dynamic SQL, no owner argument (the person is `auth.uid()`), EVERY statement filters by `user_id`, somebody else's menu gives `plan_not_found` exactly like an id that does not exist, `REVOKE` from PUBLIC and anon and `EXECUTE` for authenticated only. `remove_meal_plan` stays INVOKER (the DELETE grant does not change)
* The import (issue 211) only INSERTS drafts and reads ids, so it does not change. `export_my_data` does not change: no new table or column
* Screens: Menus is a new section (`log`, `menus`, `foods`, `targets`). The menu of the day appears only for the ACTIVE menu that has started and not ended, on a day inside the window of the log. Copy to the log uses the same row builder and the same statement as the log plus `plan_item_id`: the amount is the one written in the menu, values are copied ONLY when visible (a hidden value is not selected and the row gets null), and the menu is not touched
* The Today block selects no value of food. No menu screen has totals, counts, remaining, percentages, bars or a comparison with the log or a target. Error messages are neutral sentences in ink, never red
* Open question for the reviewer (docs/nutrition-copy-review.md): with calories and macros hidden the menu of the day shows names and amounts. A menu with a future date finishes the previous one at once, like programs

## Addendum 2026-11-17: deleting nutrition data with nutrition off (issue 226)

### Resumen

* Problema: quitar un menu pasaba por `writeGate`, que devuelve `nutrition_off`. Quitar alimentos, anotaciones, agua y objetivos redirigia a la pantalla de bienvenida. Quien apago la nutricion no podia borrar sus datos desde la interfaz, y la regla del proyecto es que los datos se pueden borrar a peticion
* DECISION: BORRAR se permite con la nutricion encendida o apagada. Crear y editar siguen exigiendo la nutricion encendida (`writeGate`). Orden en cada accion de borrar: consentimiento primero, luego el interruptor de lanzamiento (`NUTRITION_ENABLED` apagado sigue siendo 404 y rechazo, nada cambia), luego la sesion, luego la preferencia. Una preferencia que no se puede leer falla cerrado: no se borra nada
* DECISION: la pagina `/app/nutrition/saved-data` es el lugar para borrar con la nutricion apagada. Se llega desde el bloque de Mi cuenta (solo apagada). NO aparece en la navegacion ni en el control de secciones. Con la nutricion encendida redirige a la primera seccion
* DECISION, excepcion acotada a la regla "apagada no se lee nada": esta pagina lee solo `id` y nombre o fecha (`status`, `starts_on` y `ends_on` de un menu, `weekday` de un objetivo). Nunca kcal, macros, cantidades, notas ni agua en ml, sin importar las preferencias de ocultar. No muestra valores ni totales y no ofrece crear ni editar
* Despues de borrar con la nutricion apagada se vuelve a esa pagina, no a una pantalla que mandaria a la bienvenida. No hay migracion: los permisos DELETE y las politicas son del dueno y no dependen de la preferencia
* Opcional del issue, NO construido: idempotencia de copiar dos veces la misma linea del menu al registro. Ver las opciones en la PR

### Summary

* Problem: removing a menu went through `writeGate`, which returns `nutrition_off`. Removing foods, entries, water and targets redirected to the welcome screen. A person who turned nutrition off could not delete their data from the UI, and the project rule is that data can be deleted on request
* DECISION: DELETING is allowed with nutrition ON or OFF. Creating and editing still need nutrition ON (`writeGate`). Order in every delete action: consent first, then the release switch (`NUTRITION_ENABLED` off is still a 404 and a refusal, nothing changes), then the session, then the preference. A preference that cannot be read fails closed: nothing is deleted
* DECISION: the page `/app/nutrition/saved-data` is the place to delete with nutrition off. It is reached from the My account block (only while off). It is NOT in the navigation or in the section control. With nutrition ON it redirects to the first section
* DECISION, a narrow exception to the rule "off reads nothing": this page reads only `id` and a name or a date (`status`, `starts_on` and `ends_on` of a menu, `weekday` of a target). Never kcal, macros, amounts, notes or water ml, whatever the hide preferences are. It shows no values or totals and offers no create or edit
* After deleting with nutrition off the person returns to that page, not to a screen that would send them to the welcome screen. There is no migration: the DELETE grants and policies are owner based and do not depend on the preference
* Optional item of the issue, NOT built: idempotency of copying the same menu line to the log twice. The options are in the PR

## Addendum 2026-11-17: atomic update of a food with its portions (issue 223, migration 0041)

### Resumen

* Problema: editar un alimento con sus porciones eran varias sentencias desde la app, con etiquetas temporales y restauracion desde una copia. Era honesto pero no atomico: un corte entre dos sentencias dejaba el alimento a medias
* DECISION: `public.update_food_with_portions(p_food jsonb) RETURNS uuid` (migracion 0041), `SECURITY INVOKER`, `search_path` vacio, sin argumento de dueno (la persona es `auth.uid()`), cerrada a PUBLIC y anon, abierta a authenticated. Actualiza el alimento y TODAS sus porciones en una sola transaccion. Cualquier fallo lo deja todo como estaba
* DECISION, el contenido: `food_id`, `name`, los valores por 100 g que se envian y la lista COMPLETA y final de `portions` (cada una con `id` si ya existe, `label`, `grams`). Una clave de valor presente se escribe (null la borra), una ausente deja la columna como estaba: asi un valor oculto por preferencia ni se lee ni se cambia. Una porcion que no esta en la lista se borra
* DECISION, las etiquetas: el indice unico `food_portions_food_label_unique` no es diferible. La funcion revisa los duplicados sobre las etiquetas FINALES (el mismo `lower(label)` del indice), borra lo que sobra, mueve las porciones que cambian de etiqueta a una etiqueta temporal propia (`~tmp-` mas su id) que solo existe dentro de la transaccion, les pone su etiqueta y gramos finales, e inserta las nuevas. Un intercambio o una cadena de renombres funciona en una llamada y los ids de las porciones se conservan
* DECISION, el historial: `food_logs` y `meal_plan_items` guardan una COPIA de la etiqueta y los gramos de la porcion, nunca su id. La funcion no toca el historial ni los menus. Consecuencia conocida y sin cambio: si una porcion se renombra o se borra, una anotacion vieja conserva su etiqueta copiada y al editar su cantidad ya no se encuentra la porcion por etiqueta
* DECISION, errores con texto fijo que nunca repite lo enviado: 42501 sin sesion, P0002 `food_not_found` (el alimento de otra persona y un id inexistente dan la MISMA respuesta), y 23514 con prefijo `invalid_food:`, `limit_reached:`, `duplicate_food_name:`, `duplicate_portion_label:` o `portion_unknown:`. Los mismos limites de este ADR: nombre 1 a 120, etiqueta 1 a 60, gramos mayor que 0 hasta 5000, hasta 20 porciones, suma de macros hasta 105 (el CHECK cuenta tambien los valores que no se enviaron), y la misma higiene de texto de `create_meal_plan`. Ademas una etiqueta de porcion que empieza con `~tmp-` se rechaza (`invalid_food:`), porque es el inicio de las etiquetas temporales
* DECISION, concurrencia, tres candados siempre en este orden: el de la persona que usa el tope de alimentos (`foods:` y la persona), el de las porciones de ese alimento que usa el tope de porciones (`food_portions:` y el alimento, la misma clave de la migracion 0038) y luego el alimento y sus porciones `FOR UPDATE`. Es el mismo orden que un INSERT directo en `food_portions`, asi que no se cruzan. `create_meal_plan` no toma esos candados por su cuenta, solo inserta y los toman los disparadores de tope. Si algo se cruzara, PostgreSQL da 40P01 y revierte esa transaccion entera (`save_failed`, nada a medias). PGlite no puede probar dos conexiones reales: se ensaya en QAE, incluido un INSERT directo de una porcion
* DECISION, los permisos de las tablas no cambian: el dueno puede seguir editando con sentencias directas. La app nueva usa la funcion y la app anterior sigue funcionando con el esquema nuevo. Orden: migracion primero, luego despliegue. Reversa: `DROP FUNCTION`
* En la app desaparecen las etiquetas temporales, la copia y la restauracion, y con ellas los estados `restored` y `partial`. Un fallo es una respuesta clara y el alimento queda como estaba
* Pendiente: crear un alimento con sus porciones sigue siendo dos sentencias (con `created_without_portions`). Una funcion de creacion con la misma tecnica queda como seguimiento

### Summary

* Problem: editing a food with its portions was several statements from the app, with temporary labels and a restore from a snapshot. It was honest but not atomic: a cut between two statements left the food half changed
* DECISION: `public.update_food_with_portions(p_food jsonb) RETURNS uuid` (migration 0041), `SECURITY INVOKER`, empty `search_path`, no owner argument (the person is `auth.uid()`), closed to PUBLIC and anon, open to authenticated. It updates the food and ALL its portions in one transaction. Any failure leaves everything as it was
* DECISION, the content: `food_id`, `name`, the per 100 g values that are sent and the COMPLETE final list of `portions` (each with an `id` if it exists, `label`, `grams`). A value key that is present is written (null clears it), an absent one leaves the column as it was: so a value hidden by preference is neither read nor changed. A portion that is not in the list is deleted
* DECISION, the labels: the unique index `food_portions_food_label_unique` is not deferrable. The function checks duplicates on the FINAL labels (the same `lower(label)` as the index), deletes what is gone, moves the portions whose label changes to a temporary label of their own (`~tmp-` plus their id) that only exists inside the transaction, gives them their final label and grams, and inserts the new ones. A swap or a chain of renames works in one call and the portion ids are kept
* DECISION, history: `food_logs` and `meal_plan_items` keep a COPY of the label and grams of the portion, never its id. The function touches neither the history nor the menus. Known consequence, unchanged: when a portion is renamed or deleted, an old entry keeps its copied label, and editing its amount can no longer find the portion by label
* DECISION, errors with fixed texts that never repeat what was sent: 42501 without a session, P0002 `food_not_found` (the food of another person and a missing id give the SAME answer), and 23514 with the prefix `invalid_food:`, `limit_reached:`, `duplicate_food_name:`, `duplicate_portion_label:` or `portion_unknown:`. The same limits as this ADR: name 1 to 120, label 1 to 60, grams above 0 up to 5000, up to 20 portions, macro sum up to 105 (the CHECK also counts the values that were not sent), and the text hygiene of `create_meal_plan`. A portion label that starts with `~tmp-` is also refused (`invalid_food:`), because it is the start of the temporary labels
* DECISION, concurrency, three locks always in this order: the per person lock the foods cap uses (`foods:` and the person), the lock of the portions of that food the portions cap uses (`food_portions:` and the food, the same key as migration 0038), and then the food and its portions `FOR UPDATE`. It is the same order as a plain INSERT into `food_portions`, so they do not cross. `create_meal_plan` does not take these locks itself, it only inserts and the cap triggers take them. If something ever crossed, PostgreSQL gives 40P01 and rolls that whole transaction back (`save_failed`, nothing half done). PGlite cannot test two real connections: it is rehearsed on QAE, including a direct INSERT of a portion
* DECISION, the table grants do not change: the owner can still edit with plain statements. The new app uses the function and the previous app keeps working on the new schema. Order: migration first, then deploy. Rollback: `DROP FUNCTION`
* The app loses the temporary labels, the snapshot and the restore, and with them the states `restored` and `partial`. A failure is a clear answer and the food stays as it was
* Left over: creating a food with its portions is still two statements (with `created_without_portions`). A create function with the same technique is a follow up
