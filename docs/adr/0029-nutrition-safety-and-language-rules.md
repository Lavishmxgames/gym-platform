# ADR 0029: Nutrition safety and language rules

Español: [0029-nutrition-safety-and-language-rules.es.md](0029-nutrition-safety-and-language-rules.es.md)

* Status: accepted, merged on 2026-11-14 (PR #217). The sign off of the health reviewer is still open, see `docs/nutrition.md`
* Date: 2026-11-15
* Amended by: its own addendum "review of PR 220" (decision 2)
* Issue: 206 (part of 61, phase 2). The data shape is ADR 0030. Numbering: 0021 and 0022 already exist, 0028 is the exercise defaults one
* Owner decisions of 2026-11-15 are recorded in the issue and are binding

## Resumen

* La nutricion es opcional y esta apagada por defecto. La persona la activa a proposito (`nutrition_preferences.nutrition_enabled`, falso, en una tabla solo del dueno, ADR 0030) y puede apagarla cuando quiera sin perder datos. Apagada, no hay enlaces, ni consultas, ni recordatorios
* Las calorias se pueden ocultar (`hide_calories`) y los macronutrientes tambien, por separado (`hide_macros`), con el mismo patron de `hide_weight` (ADR 0017). Oculto no se consulta ni se dibuja. El agua no se juzga y no se oculta
* En la fase 2 no hay calculadora de calorias ni sugerencias automaticas. Los objetivos los escribe la persona o vienen de un plan importado. La regla de revision por peso pasa a la issue 60 (fase 3)
* Patrones prohibidos: rachas, puntos, "meta cumplida", colores de bueno o malo, "lo que falta por comer", porcentajes, recordatorios, lenguaje de culpa, palabras de dieta o de cuerpo, cualquier cruce entre entrenamiento y comida y reglas basadas en el peso. Los totales y los objetivos se muestran como dos datos separados, nunca como veredicto
* Una nota neutra para un objetivo de kcal muy bajo es una DECISION DE PUERTA del piloto que toma la persona revisora de salud, no un valor por defecto. Tambien el agua sin bandera para ocultar
* Aviso neutro que apunta a ayuda profesional, y revision de todos los textos por una persona con conocimiento de salud antes del piloto. La lista exacta esta en este ADR
* Quien ve que: solo la persona. Sin pantalla ni acceso del entrenador en la fase 2. Mas adelante solo con consentimiento explicito, solo lectura de objetivos y registro, nunca notas ni texto libre. El entrenador nunca escribe objetivos de nutricion. La migracion 0038 cierra las politicas reales que hoy dejan a un entrenador con el ambito `nutrition` leer el registro y escribir objetivos, y quita ese ambito de todos los enlaces existentes
* Analisis de riesgo de trastornos de la conducta alimentaria incluido, con lo que se hace y lo que queda abierto
* La ventana de dias del registro es la del check-in: hoy y 14 dias atras, en la zona horaria del perfil (`app.in_check_in_window`, ADR 0025)

## Context

* Issue 61 asks for targets, a menu and a food log from the reference plan of the owner. Nutrition is the most sensitive area of the product: food and weight data can harm a person who is vulnerable to disordered eating, and the pilot is five close people we know
* ADR 0014 (design rules for the dashboard) already says: no motivation based on calories or weight, no judgment, weight shown as value and date only. ADR 0017 added the choice to hide the weight. This ADR applies the same line to food
* CLAUDE.md: prescribed data and performed data stay apart, access is enforced in the database with row level security, roles from day one (user, coach, admin)
* Today the database has `food_logs`, `foods` and `nutrition_targets` since migration 0000, with policies from 0001 and 0003: `food_logs_select` and `nutrition_targets_select` (created by the loop in migration 0001, section 10) include `OR app.coach_can(user_id, 'nutrition')`. Migration 0003 (lines 45 to 66) dropped the separate coach insert and update policies and merged the coach branch into `nutrition_targets_insert` and `nutrition_targets_update` with `OR (source = 'coach' AND app.is_coach() AND app.coach_can(...))`. The restrictive provenance policies of 0001 also name the coach. `foods_select` shows rows with `created_by IS NULL` to everybody and the other `foods` policies have an admin branch. No screen uses them. That access was designed before the rules of this ADR and must change before any nutrition data exists
* Issue 61 had a review rule "losing more than 0.5 kg per week raises calories". It contradicts hide weight and ADR 0014, and it is a calculation that decides what a person eats. The owner moved it to issue 60 (phase 3)

## Options

Scope and switches
* A. Nutrition always visible, calories hideable. Rejected: a person who never asked for it would meet calories on the first screen
* B. Opt in, off by default, with hide calories and hide macros as separate preferences. Chosen
* C. One "simple mode" switch that hides every number. Rejected: some people want to see protein and not calories, and the reverse. Two flags cost one column each

Targets
* A. A calculator (for example an estimate of energy needs from height, weight, age and sex) with suggested targets. Rejected: it is an automatic recommendation about food for a body, it needs weight, it can suggest a number that is too low, and nobody on the team can take responsibility for the number
* B. Targets typed by the person or imported from a plan made by a professional. Chosen
* C. Targets that adjust by weight trend. Rejected for phase 2 (issue 60, owner decision)

Coach access
* A. Keep the current policies: a coach with the `nutrition` scope reads the log and writes targets. Rejected: it was never reviewed against these rules, the log holds free text, and a target written by someone else is a prescription that can do harm
* B. Close it now, no coach screen in phase 2, and later read only with explicit consent. Chosen (decision delegated by the owner, recommended by the tech lead)
* C. Allow targets from the coach but never the log. Rejected: the same harm, and a coach is not necessarily a nutrition professional

Progress display
* A. Neutral progress rings and bars, no red or green. Rejected: any bar that fills towards a target is a goal to be met, whatever the colour
* B. Two facts side by side (the target and what was logged), no bar, no verdict. Chosen

## Decision

### Off by default, and how to turn it off

* `nutrition_preferences.nutrition_enabled boolean NOT NULL DEFAULT false`. Nothing changes for any person until they choose it. The three flags live in a new table `nutrition_preferences` (one row per person, owner only, column level grants like `hide_weight`, ADR 0017), and NOT in `profiles`, because a coach with an accepted link reads the profile row and even the fact that nutrition is on, or that calories are hidden, is sensitive. No row, or a row that cannot be read, means nutrition off and everything hidden (fail closed). See ADR 0030
* Turning on is a short neutral welcome screen with the professional help notice and one clear button. It is a decision of the person and is never prompted again by the app
* Off means: no navigation entry, no block in Today, no link anywhere, no reads of any nutrition table, no reminder. The data stays in the database, is exported and is erased with the account as always. Turning it on again shows it as it was
* Turning off needs no confirmation text that questions the choice. One plain control in My account, next to hide weight, and a plain sentence saying the data is kept

### Hiding calories and macros

* `nutrition_preferences.hide_calories` and `nutrition_preferences.hide_macros`, both boolean NOT NULL DEFAULT false. They are display preferences only: nothing is deleted and storage works as before
* Hide calories: no number in kcal appears anywhere (targets, log entries, food values, menu items, totals, the import preview), and the screens do not read the kcal columns. A quick entry is still possible with a name and an amount
* Hide macros: the same for protein, carbohydrate and fat
* Both on: the log shows names, amounts and water only. The feature remains useful as a plain food diary
* Water is a volume the person drinks, not a judged number: it has no hide flag in phase 2. It still has no streak, no bar and no verdict. Whether water needs a flag is a question for the health reviewer (some people are told to restrict fluids, others fixate on intake)
* Hidden is not queried: hidden values are never sent to the client and never read for display, the page selects only the visible columns, so a hidden number cannot leak through a screen reader, a hidden element, a network payload or a cache. The server may read the per 100 g values at write time only to compute the copy stored in a log entry. A test per screen with the flag on checks that the response holds no value and the query holds no column
* The import must never turn a hidden number into a visible one: the preview of a file also respects both flags, and says in words that the file has values that are hidden by preference

### No calculator and no automatic suggestions in phase 2

* No estimate of needs, no "suggested target", no "you could eat", no adjustment by weight, no suggestion from the log, no AI generated plan. The `ai` value of the old `nutrition_source` enum is written by nothing
* Targets are optional and independent: kcal, protein, carbohydrate, fat and water, any subset, at least one per row, with an optional weekday for day adjustments (for example more carbohydrate on Saturday). They are written by the person (`manual`) or come from an import (`import`)
* There is no clinical floor or ceiling in the database. The ranges are only sanity ranges against typing mistakes (see ADR 0030)
* PILOT GATE (decided by the tech lead for the owner): whether to show a neutral note when a typed OR imported kcal target is very low, and the threshold and wording, is decided by the health reviewer before the pilot. It is not defaulted to no. Plans imported from third parties can contain such targets, so the import preview is covered too. The note, if wanted, only points to professional help, it does not refuse the value or recommend another one. Until the reviewer answers, nutrition does not go to the pilot

### Forbidden patterns (a copy and design scan enforces them)

* Streaks, "days in a row", "you logged N days", "best week", badges, points, levels, trophies, confetti
* "Goal met", "target reached", "on track", "off track", "over", "under", "good", "bad", "clean", "cheat", "guilt free", "earned", "burn off", "make up for", "deserve", "should", "must"
* Colours or icons that mean good or bad: no red or green totals, no check or cross against a number, no warning triangle on a quantity. Colour never carries meaning alone, as in ADR 0014
* "What is left to eat", "remaining", "N kcal to go", progress bars, rings, gauges, percentages of a target
* Comparisons: with other people, with the average, with a previous day or week, with a coach. No weekly or monthly sum, no average, no trend, no chart of calories or macros in phase 2
* Reminders and nudges: no push, no email, no banner about a day with no entry, no "you have not logged today". A day with no entry is just a day with no entry
* Shaming or pressure language in any message, including errors and empty states
* Rules based on weight: no target, review or message that reads `body_metrics`, and no weight in any nutrition screen
* Dark patterns around turning it off: no "are you sure you want to give up", no loss framing
* Body and weight loss framing words: deficit, surplus, bulk, cut, diet, healthy, unhealthy, junk, treat, indulge, and their Spanish equivalents (deficit, superavit, volumen, definicion, dieta, saludable, chatarra, premio, antojo permitido)
* Any link between training and food: "calories burned", "eat back", "net calories", "earn your meal", a total that subtracts exercise, a workout shown in a nutrition screen or food shown in a workout screen. Nutrition data and workout data are never crossed: no screen, query, export key or calculation reads both to produce one number
* Macro split shown as percentages or as a pie, donut or stacked chart
* Ranking foods or meals by calories, highlighting the highest item, sorting by calories by default
* kcal as the largest, boldest or most prominent number on any screen. The name of the food and the amount come first
* Weekly digests, emails, notifications, push, and share, screenshot or export-as-image features for nutrition
* Red or error styling for a quantity. Red is only for form validation (a field that cannot be saved), never for a value of food, a target or a total
* What is allowed: a target and the total of a day, shown as two separate facts, only when calories (or macros) are visible and a target exists, with no relation drawn between them. A plain "Logged" word on a saved entry. The target of a day as a reference label such as "Reference"

#### How the scan matches

* The scan runs on the whole `Nutrition` namespace in es and en, on the import messages and on the nutrition components. Matching is by whole word and accent insensitive, so `bueno` also catches the accented spelling and does not catch part of a longer word. A phrase that must be allowed goes in an allow list with a reason. The allow list exists from day one, with these entries and their reasons: `tienes que` and `debes` only inside validation errors about a form field (for example a required number); `volumen` and `definicion` when they mean a volume of liquid or the definition of a word, not body goals; and in English `must` and `should` inside validation errors, `over` and `under` in normal copy (for example "over there", "under the form"), and `cut` and `treat` in normal copy ("cut" a text, "treat" a value) but never next to food or body words. Every allow list entry names the key where it is used, and the reviewer approves the list
* Spanish forbidden words and phrases, at least: racha, rachas, meta cumplida, objetivo alcanzado, objetivo cumplido, te falta, te faltan, lo que queda, lo que falta, por encima, por debajo, de mas, bueno, buena, malo, mala, limpio, limpia, trampa, hacer trampa, culpa, culpable, merecer, mereces, quemar, quemado, compensar, deberias, debes, tienes que, excelente, perfecto, fallaste, sigue asi
* The Spanish list also includes the body framing words, like the English one: deficit, superavit, volumen, definicion, dieta, saludable, no saludable, chatarra, premio, antojo, permitirse
* English forbidden words and phrases, at least: streak, goal met, target reached, on track, off track, remaining, left to eat, over, under, good, bad, clean, cheat, guilt, earn, deserve, burn, make up for, should, must, great job, perfect, keep it up, plus the list of body framing words above
* The lists are data in the test, the reviewer owns them and can extend them. A word that is allowed in a context needs an allow list entry with the reason

### Neutral notice that points to professional help

* One short fixed notice on the welcome screen and in the help of the nutrition section. It says what the space is for (noting food), that it gives no advice and does not judge, and that a health professional is the right person for an eating plan or for any distress about food or weight. It does not list symptoms and does not triage, like the check-in notice
* Proposed text, to be reviewed (key `Nutrition.professionalNotice`)
  * es: "Este espacio es solo para anotar lo que comes. No da consejos ni evalua tu alimentacion. Si comer o el peso te generan angustia, o si necesitas un plan de alimentacion, habla con un profesional de la salud."
  * en: "This space is only for noting what you eat. It gives no advice and does not judge your eating. If food or weight causes you distress, or if you need an eating plan, talk to a health professional."
* It is plain text, no icon of alarm, and it is not a blocking dialog

### Who sees what

* The person sees and writes their own nutrition data. That is the only access in phase 2
* Every nutrition table has single owner row level security: select, insert, update and delete are `user_id = (SELECT auth.uid())` (for foods, the creator). The table list is in ADR 0030
* Coach: no screen and no access in phase 2. Migration 0038 closes the policies as they really are (the list with the migration of origin is in ADR 0030, "What the migrations contain"):
  * `food_logs_select` and `nutrition_targets_select` are recreated owner only
  * `nutrition_targets_insert` and `nutrition_targets_update` (merged with the coach branch by 0003) are recreated owner only, and the restrictive provenance policies stop mentioning a coach
  * the `foods` policies lose the `created_by IS NULL` read for everybody and the admin branch, and become creator only
  * `nutrition` is removed from every existing `coach_clients.scopes`, every old nutrition grant is declared void, and a CHECK stops it being set again. The coach screens of a later phase need new, narrower scopes
  * `source` can no longer be `coach` or `ai` for a new row. The old enum values stay in the type, nothing writes them
  * Tests try to break this: a coach with an accepted link and the old `nutrition` scope, a coach with every scope, an admin and an anonymous caller read and write nothing in any nutrition table, and a coach cannot create a row with `source = 'coach'` for a client or for themselves
* Admin: no policy reads nutrition data, as with the check-in (ADR 0010). Admin tools never include it
* Later phase, a new ADR is needed first. The rules fixed here are: only with explicit consent of the person for nutrition, given in a screen that names exactly what the coach will read; read only; targets and log numbers only, never notes, never free text, never the name typed in a quick entry; the person can withdraw it at any time; a hide flag of the person also hides the value from the coach. The coach never writes nutrition targets, in any phase. To read numbers without free text the later design uses a narrower scope than `nutrition` (for example separate scopes for targets and for the log) and a column limited read, because a row level policy cannot hide a column
* `plan_revisions.input_summary` must never hold nutrition data (ADR 0009 still holds) and no AI feature reads nutrition data without a new decision

### Day window

* The log reuses the check-in window: the day is today or up to 14 days back, never a later day, in the time zone of the profile (`app.in_check_in_window(user_id, day)`, ADR 0025). The insert and update policies of `food_logs` and `water_logs` use it, and an update cannot move the day, as `daily_check_ins`
* Entries older than the window that exist stay readable and removable, and cannot be edited either. A day with no entry is a normal state
* Water and macros are optional. A log with calories and free text, or only a free text name, is already enough and valid

### Eating disorder risk analysis

* Who is at risk: anyone, including people who show no sign. The pilot is five people we know and the owner can talk to each of them. That is a mitigation for the pilot, not for a larger audience. Before opening to more people this analysis is repeated with a professional
* Risks and the answer in this design

| Risk | Answer |
| --- | --- |
| Counting calories becomes a compulsion | Off by default, deliberate opt in, hide calories, hide macros, quick entry with no numbers, one plain control to turn everything off, data kept |
| A target becomes a pass or fail test | Target shown as a reference, never with a bar, ring, percentage, colour or "met". No remaining amount |
| Streaks and reminders create pressure | None, and a test scans copy and components for the forbidden words and patterns |
| Weight and food interact | No weight in nutrition, no weight based rule, hide weight stays separate (ADR 0017), the rule of issue 61 moved to issue 60 |
| Very low targets typed or imported | No calculator, so the app never produces a low number. The database holds only sanity ranges. A neutral note on a very low typed or imported target is a pilot gate for the reviewer. The notice points to a professional |
| Comparison and trend create self judgment | No sums, averages, trends or charts of intake in phase 2. No other person sees the data |
| Someone else pushes numbers (coach, family) | No coach access in phase 2. Later only by explicit consent and read only. The coach never writes targets |
| A bad day feels recorded forever | Entries can be edited and removed, within the window the day can be completed or corrected, and the account export and erasure exist |
| The notice and the copy are worded badly | A person with health knowledge reviews every string below before the pilot. No pilot access before that review |
| Distress while using it | The fixed notice points to professional help. No triage, no symptom list. The owner is reachable by the pilot people |

* Open for the reviewer, to answer before the pilot: the note for a very low kcal target (a gate, see above), whether water needs a hide flag, whether any default should differ, whether the quick entry should be even less prominent, and whether the welcome screen should ask the person to confirm they are an adult

### Copy review before the pilot

* All nutrition copy lives in the `Nutrition` namespace of `apps/web/src/i18n/messages` (es and en), plus the import messages in `packages/shared`. A person with health knowledge (for example a registered dietitian or a psychologist who knows eating disorders) reviews the whole namespace, and the review is logged in Notion and in the PR. The release of nutrition to the pilot waits for that review, as the check-in copy and threshold do
* The strings that need review (exact keys, the text above is the proposal)

| Key | Where | Why it needs review |
| --- | --- | --- |
| `Nutrition.professionalNotice` | welcome screen and section help | the only advice in the feature, tone and referral |
| `Nutrition.welcomeTitle`, `Nutrition.welcomeBody` | welcome screen | must not promise results or push use |
| `Nutrition.turnOn`, `Nutrition.turnOff`, `Nutrition.turnOffHelp` | welcome and My account | must not frame turning off as giving up, and must say data is kept |
| `Nutrition.hideCaloriesLabel`, `Nutrition.hideCaloriesHelp` | My account | must read as a normal choice, not as a treatment |
| `Nutrition.hideMacrosLabel`, `Nutrition.hideMacrosHelp` | My account | same |
| `Nutrition.targetsTitle`, `Nutrition.targetReference`, `Nutrition.targetsHelp` | targets screen | wording of "reference", never "goal" or "limit" |
| `Nutrition.targetEmpty` | targets screen | empty state must not push to set a target |
| `Nutrition.logTitle`, `Nutrition.logEmptyDay` | log | a day with no entry is neutral |
| `Nutrition.quickEntryLabel`, `Nutrition.quickEntryHelp` | log | says numbers are not needed |
| `Nutrition.totalLabel`, `Nutrition.targetLabel` | log, when visible | two separate facts, no relation drawn |
| `Nutrition.waterLabel`, `Nutrition.waterAdded` | log | water is not a judged number |
| `Nutrition.removeEntry`, `Nutrition.removeEntryConfirm` | log | neutral wording |
| `Nutrition.menuTitle`, `Nutrition.menuPrescribedHelp`, `Nutrition.copyToLog` | menu | prescribed and performed stay apart, no "follow the plan" tone |
| `Nutrition.importTitle`, `Nutrition.importPreviewWarnings`, `Nutrition.importHiddenValues` | import | warnings must not judge the plan |
| `Nutrition.errors.*` | all forms | no blame in errors, for example a value out of range |
| `Nutrition.aria.*` | screen reader labels | the same rules apply to labels |
| Low target note (gate) | targets screen and import preview | whether a note is wanted for a very low typed or imported kcal target, the threshold and the wording. The pilot waits for this answer |
| Water hide flag (gate) | My account | whether water needs its own flag |

* There is no assistant prompt text in the nutrition import: health data must not be pasted into a third party assistant, the import is a file made by the person (ADR 0030)
* Automated checks for the rest: the scan described above for forbidden words, symbols and exclamation marks, and a scan of the nutrition components that rejects colour classes that mean good or bad or red outside form validation. These tests help and do not replace the human review

## Consequences

* Easier: the feature can ship to a vulnerable person safely by default, the same flags can later gate any new number, and the database already refuses what the rules forbid
* Easier: closing coach access now means no nutrition data has ever been readable by a coach, so there is nothing to retract
* Harder: no totals over time, no charts and no reminders will disappoint people who want them. That is on purpose and can be revisited only with a health reviewer
* Harder: a later coach feature needs its own ADR, narrower scopes and a column limited read
* Harder: the copy scan is a blunt tool and can block a harmless word. The reviewer owns the list
* Migration 0038 changes existing policies, so it needs a rollback header and the tests above. A previous app never used these tables, so nothing breaks
* Would make us reverse or revisit: a health reviewer asking for a stricter rule, any report of harm from a pilot person (turn the feature off for everyone first), or opening beyond the five pilot people

## Rollback

* The behaviour is in the app and in migration 0038 (ADR 0030). To stop using nutrition: set `nutrition_enabled` to false for everyone and hide the navigation. To undo the closing of coach access (not recommended) restore the policies of migrations 0001 and 0003 from the header of 0038

## Addendum 2026-11-15: owner decisions for the screens of issue 209

### Resumen

* El dueno aprobo el boceto de las pantallas de la issue 209 y estas decisiones. Obligan igual que el resto de este ADR
* 1. Con nutricion apagada no hay ningun enlace en ninguna parte, salvo Mi cuenta, que es la unica puerta. La pantalla de bienvenida solo se llega desde ahi y no lee ninguna tabla de nutricion
* 2. Al encender, la persona responde "Quieres ver calorias?" con "No" elegido de antemano. `hide_calories` queda en verdadero al activar, salvo que la persona elija que si. Cualquier valor que no sea exactamente "yes" cuenta como no. `hide_macros` no se pregunta y conserva su valor (falso en la primera activacion)
* 3. Los totales usan palabras neutras como "Suma de las entradas con kcal", nunca un conteo como "6 de 8 tienen calorias"
* 4. No se muestra ningun objetivo de referencia en el registro
* 5. Los ajustes para ocultar viven en Mi cuenta Y como un enlace al pie de cada pantalla de nutricion
* 6. El agua no tiene bandera para ocultar ni botones de cantidad rapida
* 7. La nota para un objetivo de kcal muy bajo es una DECISION DE PUERTA del piloto. El hueco esta dibujado bajo el formulario de objetivos y oculto detras de una constante (`LOW_TARGET_NOTE_ENABLED`, falsa) y de un umbral que no existe (`LOW_TARGET_KCAL_THRESHOLD`, nulo) hasta que la persona revisora de salud decida el umbral y el texto. No se inventa ningun umbral clinico ni ningun texto
* 8. Sin confirmacion de mayoria de edad en el piloto
* 9. Los nombres de las tomas son Desayuno, Comida, Cena y Colacion (en: Breakfast, Lunch, Dinner, Snack). Nutricion es el quinto elemento de la navegacion SOLO cuando esta encendida, con las secciones Registro, Mis alimentos y Objetivos. La issue 209 construye el marco y Objetivos. Registro y Mis alimentos son de la issue 210: hasta entonces NO estan en la navegacion ni como enlaces, porque un enlace a una pagina que no existe es un enlace roto. El control de secciones aparece solo cuando hay mas de una, y la issue 210 agrega sus entradas a `apps/web/src/lib/nutrition-sections.ts`
* 10. Quitar un objetivo usa una confirmacion corta en la misma linea, como descartar un entrenamiento, y se permite fuera de cualquier ventana (los datos son de la persona)
* 11. Los valores copiados de un alimento llegan rellenados y editables (issue 210)
* Textos: la lista completa para la persona revisora esta en `docs/nutrition-copy-review.md`, con la propuesta del aviso de ayuda profesional marcada

### Summary

* The owner approved the sketch of the screens of issue 209 and these decisions. They bind like the rest of this ADR
* 1. With nutrition off there is no link anywhere except My account, which is the only door. The welcome screen is reached only from there and reads no nutrition table
* 2. When turning it on, the person is asked "Do you want to see calories?" with "No" preselected. `hide_calories` is true at activation unless the person chooses yes. Any value that is not exactly "yes" counts as no. `hide_macros` is not asked and keeps its value (false on the first activation)
* 3. Totals use neutral wording such as "Sum of the entries with kcal", never a count like "6 of 8 have calories"
* 4. No reference target is shown on the log
* 5. The hide settings live in My account AND as a link at the foot of each nutrition screen
* 6. Water has no hide flag and no quick amount chips
* 7. The note for a very low kcal target is a pilot GATE decision. The slot is drawn under the targets form and hidden behind a constant (`LOW_TARGET_NOTE_ENABLED`, false) and a threshold that does not exist (`LOW_TARGET_KCAL_THRESHOLD`, null) until the health reviewer decides the threshold and the text. No clinical threshold and no text are invented
* 8. No adult confirmation for the pilot
* 9. Meal names are Desayuno, Comida, Cena and Colacion (en: Breakfast, Lunch, Dinner, Snack). Nutrition is the fifth navigation item ONLY when it is on, with the sections Log, My foods and Targets. Issue 209 builds the shell and Targets. Log and My foods belong to issue 210: until then they are NOT in the navigation or as links, because a link to a page that does not exist is a dead link. The section control is drawn only when there is more than one, and issue 210 adds its entries to `apps/web/src/lib/nutrition-sections.ts`
* 10. Removing a target uses a short inline confirm like the workout discard, and it is allowed outside any window (the data is the person's)
* 11. Copied food values arrive prefilled and editable (issue 210)
* Copy: the full list for the reviewer is in `docs/nutrition-copy-review.md`, with the proposal of the professional help notice marked

### Addendum, review of PR 220: release switch and changes to decision 2

#### Resumen

* Los textos de salud, la nota de kcal muy bajo y la bandera del agua no estan firmados por la persona revisora, asi que TODA la funcion de nutricion queda detras de un interruptor del servidor: la variable de entorno `NUTRITION_ENABLED`, que se lee SOLO en el servidor (nunca `NEXT_PUBLIC`) y vale encendido unicamente si es exactamente el texto `true`. Faltante, vacia o cualquier otro valor es apagado
* Apagado: el bloque de Mi cuenta no se dibuja, la quinta entrada de la navegacion no se dibuja, `/app/nutrition` y `/app/nutrition/targets` responden 404, y cada accion de nutricion se niega con un error fijo antes de tocar la base de datos (despues de la comprobacion del consentimiento, que va siempre primera)
* El interruptor se quita cuando la persona revisora de salud firme. La lista de pendientes esta en la issue de la puerta del piloto
* Cambio a la decision 2: los macros son un sustituto de las calorias. Responder "No" a ver calorias tambien pone `hide_macros` en verdadero al activar, y "Si" muestra ambos. Cada uno se puede cambiar por separado despues en Mi cuenta y al pie de cada pantalla. Una reactivacion reescribe ambos con la nueva respuesta
* Solo `activateNutritionAction` enciende nutricion. El bloque de Mi cuenta nunca la enciende: una peticion armada a mano se rechaza si nutricion no esta ya encendida
* Una confirmacion junto a un numero se muestra en tinta, sin marca de verificacion ni verde

#### Summary

* The health copy, the low kcal note and the water flag are not signed off by the reviewer, so the WHOLE nutrition feature sits behind a server switch: the environment variable `NUTRITION_ENABLED`, read ONLY on the server (never `NEXT_PUBLIC`), which is on only when it is exactly the text `true`. Missing, empty or any other value is off
* Off: the My account block is not drawn, the fifth navigation entry is not drawn, `/app/nutrition` and `/app/nutrition/targets` answer 404, and every nutrition action refuses with a fixed error before touching the database (after the consent check, which always goes first)
* The switch is removed when the health reviewer signs off. The to do list is in the pilot gate issue
* Change to decision 2: macros are a proxy for calories. Answering "No" to seeing calories also sets `hide_macros` to true at activation, and "Yes" shows both. Each can be changed on its own afterwards in My account and at the foot of each screen. A re-activation rewrites both from the new answer
* Only `activateNutritionAction` turns nutrition on. The My account block never turns it on: a hand made request is refused unless nutrition is already on
* A confirmation next to a number is shown in ink, with no check mark and no green
